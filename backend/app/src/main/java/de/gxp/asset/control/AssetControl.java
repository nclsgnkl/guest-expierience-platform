package de.gxp.asset.control;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.api.model.ApiErrorDetail;
import de.gxp.api.model.AssetKind;
import de.gxp.api.model.AssetMetadataDto;
import de.gxp.api.model.AssetUseDto;
import de.gxp.asset.entity.Asset;
import de.gxp.asset.entity.AssetMapper;
import de.gxp.audit.control.AuditControl;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.CacheControl;
import jakarta.ws.rs.core.EntityTag;
import jakarta.ws.rs.core.HttpHeaders;
import jakarta.ws.rs.core.Response;

/**
 * Control — binary assets. Upload pipeline:
 * app-level 10 MiB cap (413 — the HTTP layer's limit is set higher so THIS
 * error answers), content-vs-declared verification by decoding (400),
 * downscale beyond the kind's longest edge, sha/dimensions/size computed over the STORED
 * bytes. Delivery: strong SHA-256 ETag, 304 on If-None-Match, kept by a browser for one token.
 *
 * <p>Note on {@link #binary}: the generated interface returns {@code File}
 * (jaxrs-spec's binary mapping, returnResponse is global-only), which cannot
 * carry ETag/Cache-Control — so this method ALWAYS throws the fully built
 * {@link Response} (200 or 304), the same "outcomes are thrown from the
 * Control" channel every non-2xx already uses. No temp files, bytes are
 * streamed from the entity.
 */
@ApplicationScoped
public class AssetControl {

    static final int MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MiB, pinned

    /** How long a kiosk may keep what never changes under its address. */
    public static final int GUEST_MAX_AGE_SECONDS = 2592000;

    private static final Map<String, String> FORMAT_BY_MIME = Map.of(
            "image/png", "png",
            "image/jpeg", "jpeg");

    private final AssetRepository repository;
    private final HttpHeaders requestHeaders;
    private final AuditControl auditControl;

    AssetControl(AssetRepository repository, HttpHeaders requestHeaders, AuditControl auditControl) {
        this.repository = repository;
        this.requestHeaders = requestHeaders;
        this.auditControl = auditControl;
    }

    @Transactional
    public AssetMetadataDto upload(AssetKind kind, String name, File body) {
        if (body == null || body.length() == 0) {
            throw ApiErrors.badRequest("empty-body", "The request carries no image bytes");
        }
        if (body.length() > MAX_UPLOAD_BYTES) {
            throw ApiErrors.payloadTooLarge("asset-too-large",
                    "The upload exceeds the 10 MiB asset cap");
        }
        String declaredMime = requestHeaders.getMediaType() == null ? ""
                : requestHeaders.getMediaType().getType() + "/" + requestHeaders.getMediaType().getSubtype();
        String expectedFormat = FORMAT_BY_MIME.get(declaredMime);
        if (expectedFormat == null) {
            throw ApiErrors.badRequest("unsupported-media-type", "Only image/png and image/jpeg are accepted");
        }
        byte[] uploaded = readAll(body);
        String actualFormat = ImageProcessor.detectFormat(uploaded);
        if (!expectedFormat.equals(actualFormat)) {
            throw ApiErrors.badRequest("content-type-mismatch",
                    "The declared content type does not match the decoded image format");
        }
        ImageProcessor.ProcessedImage stored;
        try {
            stored = ImageProcessor.process(uploaded, expectedFormat, maxEdgeOf(kind));
        } catch (IOException e) {
            stored = null;
        }
        if (stored == null) {
            throw ApiErrors.badRequest("undecodable-image", "The body does not decode as the declared image format");
        }
        Asset asset = new Asset();
        asset.mimeType = declaredMime;
        asset.byteSize = stored.bytes().length;
        asset.width = stored.width();
        asset.height = stored.height();
        asset.sha256 = stored.sha256();
        asset.kind = kind.name();
        asset.data = stored.bytes();
        asset.name = name == null ? "" : name.replaceAll("\\p{Cntrl}", "").strip();
        asset.uploadedAt = Instant.now().truncatedTo(ChronoUnit.MICROS);
        asset.thumbnail = stored.thumbnail();
        repository.persist(asset);
        AssetMetadataDto created = AssetMapper.toDto(asset);
        auditControl.record(AuditControl.ACTION_CREATE, AuditControl.ENTITY_ASSET, String.valueOf(created.getId()), null);
        return created;
    }

    @Transactional
    public List<AssetMetadataDto> list() {
        Map<Long, List<AssetUseDto>> uses = repository.uses(null).stream().collect(Collectors.groupingBy(
                AssetUse::assetId, Collectors.mapping(AssetUse::toDto, Collectors.toList())));
        return repository.listMetadata().stream().map(AssetMapper::toDto)
                .map(image -> image.uses(uses.getOrDefault(image.getId(), List.of()))).toList();
    }

    /** Always throws the built 200/304 Response — see the class comment. */
    @Transactional
    public File binary(Long assetId, String ifNoneMatch) {
        Asset asset = repository.findById(assetId);
        if (asset == null) {
            throw ApiErrors.notFound("unknown-asset", "No asset " + assetId);
        }
        throw deliver(asset.data, asset.mimeType, asset.sha256, ifNoneMatch, 3600);
    }

    /** Always throws the built 200/304 Response, like {@link #binary}, but keeps a thumbnail made on the way. */
    @Transactional(dontRollbackOn = WebApplicationException.class)
    public File thumbnail(Long assetId, String ifNoneMatch) {
        AssetRepository.Thumbnail thumbnail = repository.thumbnailOf(assetId);
        if (thumbnail == null) {
            throw ApiErrors.notFound("unknown-asset", "No asset " + assetId);
        }
        byte[] bytes = thumbnail.bytes() == null ? firstThumbnail(assetId, thumbnail.mimeType()) : thumbnail.bytes();
        throw deliver(bytes, thumbnail.mimeType(), thumbnail.sha256() + "-" + ImageProcessor.THUMBNAIL_EDGE,
                ifNoneMatch, 3600);
    }

    private byte[] firstThumbnail(long assetId, String mimeType) {
        try {
            byte[] made = ImageProcessor.thumbnail(() -> {
                byte[] image = repository.dataOf(assetId);
                if (image == null) {
                    // deleted while this waited
                    throw ApiErrors.notFound("unknown-asset", "No asset " + assetId);
                }
                return image;
            }, FORMAT_BY_MIME.get(mimeType));
            repository.keepThumbnail(assetId, made);
            return made;
        } catch (IOException e) {
            throw new IllegalStateException("Asset " + assetId + " does not decode");
        }
    }

    /**
     * Guest delivery variant: the same thrown-Response binary
     * path, but kept for longer: a replaced image gets a new id. Reachability is
     * {@code GuestControl}'s check (its named 404 answers first); the
     * unknown-id branch here is the defensive backstop with the same code.
     */
    @Transactional
    public File guestBinary(Long assetId, String ifNoneMatch) {
        Asset asset = repository.findById(assetId);
        if (asset == null) {
            throw ApiErrors.notFound("asset-not-found", "No such asset");
        }
        throw deliver(asset.data, asset.mimeType, asset.sha256, ifNoneMatch, GUEST_MAX_AGE_SECONDS);
    }

    /**
     * A factory reset lets the ids begin at 1 again, so the same address can have another image
     * then. No token outlives a reset: hence {@code Vary}, or a browser would show the old one.
     */
    private static WebApplicationException deliver(byte[] bytes, String mimeType, String tag,
            String ifNoneMatch, int maxAgeSeconds) {
        CacheControl cacheControl = new CacheControl();
        cacheControl.setPrivate(true);
        cacheControl.setMaxAge(maxAgeSeconds);
        boolean isKnown = ifNoneMatch != null && tag.equals(ifNoneMatch.replace("\"", ""));
        return new WebApplicationException((isKnown ? Response.notModified() : Response.ok(bytes, mimeType))
                .tag(new EntityTag(tag))
                .cacheControl(cacheControl)
                .header(HttpHeaders.VARY, HttpHeaders.AUTHORIZATION)
                .build());
    }

    @Transactional
    public void delete(Long assetId) {
        Asset asset = repository.findById(assetId);
        if (asset == null) {
            throw ApiErrors.notFound("unknown-asset", "No asset " + assetId);
        }
        List<String> referrers = repository.uses(assetId).stream().map(AssetUse::reference).toList();
        if (!referrers.isEmpty()) {
            throw ApiErrors.conflict("asset-in-use",
                    "The asset is still referenced — remove the references first",
                    referrers.stream()
                            .map(referrer -> new ApiErrorDetail("Referenced by " + referrer).reference(referrer))
                            .toList());
        }
        repository.delete(asset);
        auditControl.record(AuditControl.ACTION_DELETE, AuditControl.ENTITY_ASSET, String.valueOf(assetId), null);
    }

    /**
     * Cross-feature check (Property/Room Controls inject this): the
     * referenced asset must exist and be of the expected kind.
     */
    @Transactional
    public void requireKind(Long assetId, AssetKind expectedKind, String fieldName) {
        if (assetId == null) {
            return;
        }
        Asset asset = repository.findById(assetId);
        if (asset == null) {
            throw ApiErrors.badField(fieldName, "unknown-asset", fieldName + " references a nonexistent asset");
        }
        if (!expectedKind.name().equals(asset.kind)) {
            throw ApiErrors.badField(fieldName, "asset-kind-mismatch",
                    fieldName + " must reference an asset of kind " + expectedKind.name());
        }
    }

    /** The same for the images of a module's content; answers {@code 400} naming those that are unusable. */
    @Transactional
    public void requireKind(Collection<Long> assetIds, AssetKind expectedKind) {
        if (assetIds.isEmpty()) {
            return;
        }
        Map<Long, String> kinds = repository.kindsOf(assetIds);
        requireNone(assetIds.stream().filter(id -> !kinds.containsKey(id)).toList(), "unknown-asset",
                "An image does not exist");
        requireNone(assetIds.stream().filter(id -> !expectedKind.name().equals(kinds.get(id))).toList(),
                "asset-kind-mismatch", "An image is not of the kind " + expectedKind.name());
    }

    private static void requireNone(List<Long> unusable, String code, String message) {
        if (!unusable.isEmpty()) {
            throw ApiErrors.badRequest(code, message, unusable.stream().sorted()
                    .map(id -> new ApiErrorDetail("Asset " + id).reference(String.valueOf(id))).toList());
        }
    }

    /** Images of places come in large numbers and are never shown on the whole screen. */
    private static int maxEdgeOf(AssetKind kind) {
        return kind == AssetKind.PLACE ? 1600 : 2560;
    }

    private static byte[] readAll(File body) {
        try {
            return Files.readAllBytes(body.toPath());
        } catch (IOException e) {
            throw ApiErrors.badRequest("unreadable-body", "The request body could not be read");
        }
    }
}
