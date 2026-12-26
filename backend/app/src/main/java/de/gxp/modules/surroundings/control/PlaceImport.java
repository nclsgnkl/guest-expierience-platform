package de.gxp.modules.surroundings.control;

import java.io.BufferedOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.nio.channels.Channels;
import java.nio.channels.ClosedByInterruptException;
import java.nio.channels.FileChannel;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;
import java.util.stream.Collectors;

import org.jboss.logging.Logger;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/** Loads the places of an area, out of the newest OpenStreetMap extracts that cover it. */
final class PlaceImport {

    /**
     * @param bytes     of all extracts, at the most
     * @param places    stored, at the most
     * @param freeBytes disk space that must stay free beside the extract, for the database and its log
     * @param timeout   for all requests
     */
    record Limits(long bytes, int places, long freeBytes, Duration timeout) {

        static final Limits DEFAULT = new Limits(3L << 30, 200_000, 1L << 30, Duration.ofHours(3));
    }

    private static final Logger LOG = Logger.getLogger(PlaceImport.class);

    private static final int MAX_LIST_BYTES = 20 << 20;
    private static final String LATEST = "-latest.osm.pbf";
    private static final String DATED = "-\\d{6}\\.osm\\.pbf";

    private final AreaStore store;
    private final ObjectMapper mapper;
    private final URI listUrl;
    private final String userAgent;
    private final Limits limits;

    /** @param listUrl the list of extracts; they must lie on the same server */
    PlaceImport(AreaStore store, ObjectMapper mapper, String listUrl, String userAgent, Limits limits) {
        this.store = store;
        this.mapper = mapper;
        this.listUrl = URI.create(listUrl);
        this.userAgent = userAgent;
        this.limits = limits;
    }

    /**
     * Replaces the stored places, unless they are from these extracts and of this area already.
     *
     * @param kept see {@link AreaStore#replacePlaces}
     */
    void load(MapArea area, Supplier<Set<String>> kept) throws LoadException, IOException, InterruptedException {
        // follows no redirect by itself: each must stay on the server
        try (AreaDownload download = new AreaDownload(userAgent, limits.timeout(), HttpClient.Redirect.NEVER)) {
            List<URI> extracts = new ArrayList<>();
            for (String latest : Extracts.covering(area, list(download))) {
                extracts.add(dated(download, latest));
            }
            String source = extracts.stream().map(PlaceImport::name).sorted().collect(Collectors.joining(","));
            if (store.holds(AreaPart.PLACES, area, source)) {
                store.unchanged(AreaPart.PLACES);
                LOG.info("Places are up to date");
                return;
            }
            Map<URI, Long> sizes = new HashMap<>();
            for (URI extract : extracts) {
                sizes.put(extract, download.size(extract));
            }
            if (sizes.values().stream().mapToLong(Long::longValue).sum() > limits.bytes()) {
                throw new LoadException(LoadException.TOO_LARGE, "the extracts pass the size limit");
            }
            Map<String, Place> places = new HashMap<>();
            for (URI extract : extracts) {
                read(download, extract, sizes.get(extract), area, places);
            }
            if (places.isEmpty()) {
                throw LoadException.invalid("no place in the area");
            }
            store.replacePlaces(area, source, places.values(), kept);
            LOG.infof("Places loaded: %d out of %d extracts", places.size(), extracts.size());
        }
    }

    private JsonNode list(AreaDownload download) throws LoadException, InterruptedException {
        byte[] list = download.whole(listUrl.toString(), MAX_LIST_BYTES);
        try {
            return mapper.readTree(list);
        } catch (JsonProcessingException e) {
            throw LoadException.invalid("broken list of extracts");
        } catch (IOException e) {
            throw LoadException.invalid("unreadable list of extracts");
        }
    }

    /** The file with a date behind the one always called the latest, so that both requests mean the same. */
    private URI dated(AreaDownload download, String latest) throws LoadException, InterruptedException {
        URI url;
        try {
            url = URI.create(latest);
        } catch (IllegalArgumentException e) {
            throw LoadException.invalid("unreadable address of an extract");
        }
        if (!sameServer(url) || !url.getRawPath().endsWith(LATEST)) {
            throw LoadException.invalid("unexpected address of an extract");
        }
        URI dated = download.redirect(url);
        String region = url.getRawPath().substring(0, url.getRawPath().length() - LATEST.length());
        if (!sameServer(dated) || dated.getRawQuery() != null || !dated.getRawPath().startsWith(region)
                || !dated.getRawPath().substring(region.length()).matches(DATED)) {
            throw LoadException.invalid("unexpected redirect");
        }
        return dated;
    }

    private boolean sameServer(URI url) {
        return listUrl.getScheme().equals(url.getScheme()) && listUrl.getRawAuthority().equals(url.getRawAuthority())
                && url.getRawPath() != null;
    }

    /** For example {@code sachsen-anhalt-261224}. */
    private static String name(URI extract) {
        String path = extract.getRawPath();
        return path.substring(path.lastIndexOf('/') + 1, path.length() - ".osm.pbf".length());
    }

    private void read(AreaDownload download, URI extract, long size, MapArea area, Map<String, Place> places)
            throws LoadException, IOException, InterruptedException {
        Path path = Files.createTempFile("gxp-places-", ".osm.pbf");
        // the name is gone as soon as the file is open: whatever ends the run, a killed
        // process too, the system frees the space
        try (FileChannel file = FileChannel.open(path, StandardOpenOption.READ, StandardOpenOption.WRITE,
                StandardOpenOption.DELETE_ON_CLOSE)) {
            if (Files.getFileStore(path.getParent()).getUsableSpace() - size < limits.freeBytes()) {
                throw new LoadException(LoadException.INSUFFICIENT_SPACE, "not enough free disk space");
            }
            OutputStream out = new BufferedOutputStream(Channels.newOutputStream(file), 1 << 16);
            download.copy(extract, size, out);
            out.flush();
            PlaceReader.read(file, area, limits.places(), places);
        } catch (ClosedByInterruptException e) {
            throw new InterruptedException();
        } finally {
            Files.deleteIfExists(path);
        }
    }
}
