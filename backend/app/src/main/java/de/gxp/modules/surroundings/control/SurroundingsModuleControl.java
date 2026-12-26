package de.gxp.modules.surroundings.control;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import de.gxp.api.model.SurroundingsAdoptedPlaceDto;
import de.gxp.api.model.SurroundingsBenefitDto;
import de.gxp.api.model.SurroundingsExtrasDto;
import de.gxp.api.model.SurroundingsLiveDto;
import de.gxp.api.model.SurroundingsMapPlaceDto;
import de.gxp.api.model.SurroundingsModuleContentDto;
import de.gxp.api.model.SurroundingsOwnPlaceDto;
import de.gxp.api.model.SurroundingsPartDto;
import de.gxp.api.model.SurroundingsPlaceDto;
import de.gxp.api.model.SurroundingsPositionDto;
import de.gxp.api.model.SurroundingsRouteDto;
import de.gxp.api.model.SurroundingsRouteLegDto;
import de.gxp.api.model.SurroundingsRoutePointDto;
import de.gxp.api.model.SurroundingsStateDto;
import de.gxp.api.model.SurroundingsStopDto;
import de.gxp.api.model.SurroundingsViewDto;
import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.modulespi.FileModule;
import de.gxp.modulespi.ImageModule;
import de.gxp.modulespi.LiveDataModule;
import de.gxp.modulespi.ModuleContentStore;
import de.gxp.modulespi.ModuleContext;
import de.gxp.modulespi.ModuleFile;
import de.gxp.modulespi.ModuleTexts;
import de.gxp.modulespi.NightlyModule;
import de.gxp.modulespi.OfferedPlace;
import de.gxp.modulespi.OfferedRoute;
import de.gxp.modulespi.PropertyTimeZone;
import de.gxp.modulespi.RoomPlaces;
import io.quarkus.runtime.StartupEvent;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;

/**
 * Control: the {@code surroundings} module, the places around the property, from map
 * data the box loads itself and from the manager. No request waits for a load.
 */
@ApplicationScoped
public class SurroundingsModuleControl implements LiveDataModule<SurroundingsModuleContentDto>,
        ImageModule<SurroundingsModuleContentDto>, FileModule<SurroundingsModuleContentDto>, NightlyModule {

    private static final int MIN_QUERY_LENGTH = 2;
    private static final Set<String> ROUTE_FILTER = Set.of("stop", "line");
    private static final String TILE_TYPE = "application/vnd.mapbox-vector-tile";

    private final ModuleContentStore contents;
    private final ModuleTexts texts;
    private final PropertyTimeZone property;
    private final AreaStore store;
    private final AreaLoader loader;
    private final AreaUpdates updates;
    private final Surroundings surroundings;

    SurroundingsModuleControl(ModuleContentStore contents, ModuleTexts texts, PropertyTimeZone property,
            AreaStore store,
            AreaLoader loader, AreaUpdates updates, Surroundings surroundings) {
        this.contents = contents;
        this.texts = texts;
        this.property = property;
        this.store = store;
        this.loader = loader;
        this.updates = updates;
        this.surroundings = surroundings;
    }

    @Override
    public String key() {
        return "surroundings";
    }

    @Override
    public Class<SurroundingsModuleContentDto> contentClass() {
        return SurroundingsModuleContentDto.class;
    }

    @Override
    public int schemaVersion() {
        return 1;
    }

    /** What the manager wrote: only here can its texts be resolved. The places are in the live data. */
    @Override
    public Object guestView(SurroundingsModuleContentDto content, ModuleContext context) {
        if (content.getPosition() == null) {
            return null;
        }
        LocalDate today = LocalDate.now(property.timeZone());
        Map<String, SurroundingsExtrasDto> extras = new LinkedHashMap<>();
        content.getAdoptedPlaces()
                .forEach(adopted -> extras.put(adopted.getPlace(), resolved(adopted.getExtras(), context, today)));
        content.getOwnPlaces().forEach(own -> extras.put(own.getId(), resolved(own.getExtras(), context, today)));
        return new SurroundingsViewDto()
                .version(version(content, store.state(AreaPart.PLACES).loadedAt()))
                .mapVersion(mapVersion(content, store.state(AreaPart.MAP)))
                .position(content.getPosition())
                .signature(resolved(content.getSignature(), context))
                .extras(extras);
    }

    private static String version(SurroundingsModuleContentDto content, Instant loadedAt) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256")
                    .digest((content + "|" + loadedAt).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash, 0, 8);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** @param content with a position; {@code null} unless the map is that of its surroundings */
    private static String mapVersion(SurroundingsModuleContentDto content, AreaStore.State map) {
        return area(content).key().equals(map.area())
                ? Long.toString(map.loadedAt().toEpochMilli(), Character.MAX_RADIX) : null;
    }

    /** The tiles of the map, by {@code z-x-y}; the version is the {@code mapVersion} of the guest view. */
    @Override
    public ModuleFile file(SurroundingsModuleContentDto content, String version, String name) {
        Tile tile = Tile.named(name);
        if (tile == null || content.getPosition() == null) {
            return null;
        }
        AreaStore.State map = store.state(AreaPart.MAP);
        byte[] data = version.equals(mapVersion(content, map)) ? store.tile(tile, map.loadedAt()) : null;
        return data == null ? null : new ModuleFile(data, TILE_TYPE, true);
    }

    @Override
    public Set<Long> images(SurroundingsModuleContentDto content) {
        return Stream.concat(content.getAdoptedPlaces().stream().map(SurroundingsAdoptedPlaceDto::getExtras),
                content.getOwnPlaces().stream().map(SurroundingsOwnPlaceDto::getExtras))
                .flatMap(extras -> extras.getImages().stream()).collect(Collectors.toSet());
    }

    @Override
    public Set<Long> guestImages(SurroundingsModuleContentDto content) {
        return content.getPosition() == null ? Set.of() : images(content);
    }

    private static SurroundingsExtrasDto resolved(SurroundingsExtrasDto extras, ModuleContext context,
            LocalDate today) {
        SurroundingsBenefitDto benefit = extras.getBenefit();
        boolean over = benefit == null || benefit.getLastDay() != null && today.isAfter(benefit.getLastDay());
        return new SurroundingsExtrasDto()
                .note(resolved(extras.getNote(), context))
                .images(extras.getImages())
                .recommended(extras.getRecommended())
                .partner(extras.getPartner())
                .link(extras.getLink())
                .benefit(over ? null : new SurroundingsBenefitDto()
                        .offer(resolved(benefit.getOffer(), context))
                        .redemption(resolved(benefit.getRedemption(), context))
                        .lastDay(benefit.getLastDay()));
    }

    private static Map<String, String> resolved(Map<String, String> templates, ModuleContext context) {
        return templates.isEmpty() ? templates : context.resolve(templates);
    }

    @Override
    public Object liveData(SurroundingsModuleContentDto content, Map<String, String> filter, RoomPlaces places) {
        if (!filter.isEmpty() && !filter.keySet().equals(ROUTE_FILTER)) {
            throw ApiErrors.badRequest("validation-failed", "filter knows stop and line, only together");
        }
        if (content.getPosition() == null) {
            return null;
        }
        List<SurroundingsPlaceDto> adopted = surroundings.adopted(content);
        List<SurroundingsPlaceDto> all = new ArrayList<>(adopted);
        all.addAll(Surroundings.own(content));
        return new SurroundingsLiveDto()
                .loadedAt(adopted.isEmpty() ? null : utc(store.state(AreaPart.PLACES).loadedAt()))
                .timeZone(property.timeZone().getId())
                .places(all)
                .stops(places.places().stream().map(stop -> stop(stop, content.getPosition())).toList())
                .route(filter.isEmpty() ? null : route(places.route(filter.get("stop"), filter.get("line"))));
    }

    private static SurroundingsStopDto stop(OfferedPlace stop, SurroundingsPositionDto position) {
        return new SurroundingsStopDto().id(stop.id()).kind(stop.kind()).name(stop.name())
                .lat(stop.lat()).lon(stop.lon())
                .distance(Surroundings.metres(position, stop.lat(), stop.lon())).lines(stop.routes());
    }

    private static SurroundingsRouteDto route(OfferedRoute route) {
        return route == null ? null : new SurroundingsRouteDto()
                .points(route.points().stream().map(point -> new SurroundingsRoutePointDto()
                        .name(point.name()).lat(point.lat()).lon(point.lon()).only(point.only())).toList())
                .here(route.here())
                .legs(route.legs().stream()
                        .map(leg -> new SurroundingsRouteLegDto().from(leg.from()).to(leg.to())).toList())
                .ends(route.ends())
                .varies(route.varies());
    }

    @Override
    public void runNightly() {
        updates.renewTonight(this::wish);
    }

    /** Goes on with what a restart cut off or left waiting. */
    void onStart(@Observes StartupEvent event) {
        updates.check(this::wish);
    }

    private AreaUpdates.Wish wish() {
        SurroundingsModuleContentDto content = get();
        return new AreaUpdates.Wish(area(content), content.getAutomaticUpdates(), content.getAdoptedPlaces().stream()
                .map(SurroundingsAdoptedPlaceDto::getPlace).collect(Collectors.toSet()));
    }

    /** {@code null} without a position. */
    private static MapArea area(SurroundingsModuleContentDto content) {
        SurroundingsPositionDto position = content.getPosition();
        return position == null ? null : MapArea.around(position.getLat(), position.getLon());
    }

    public SurroundingsModuleContentDto get() {
        return contents.read(this).orElseGet(() -> ContentRules.complete(new SurroundingsModuleContentDto()));
    }

    public SurroundingsModuleContentDto replace(SurroundingsModuleContentDto content, String ifMatch) {
        ContentRules.complete(content);
        ContentRules.validate(content, texts);
        contents.write(this, content, ifMatch);
        updates.check(this::wish);
        return content;
    }

    /** Either of them may be {@code null}, not both. */
    public List<SurroundingsMapPlaceDto> search(String query, String category) {
        if (query == null && category == null) {
            throw ApiErrors.badRequest("validation-failed", "query or category is needed");
        }
        String text = query == null ? "" : Place.searchable(query);
        if (query != null && text.length() < MIN_QUERY_LENGTH) {
            throw ApiErrors.badRequest("validation-failed",
                    "query needs at least " + MIN_QUERY_LENGTH + " letters or digits");
        }
        if (category != null && Arrays.stream(PlaceCategory.values()).noneMatch(known -> known.key.equals(category))) {
            throw ApiErrors.badRequest("validation-failed", "category is unknown");
        }
        SurroundingsModuleContentDto content = get();
        if (store.state(AreaPart.PLACES).loadedAt() == null) {
            throw ApiErrors.serviceUnavailable("surroundings-places-missing", "No places are loaded yet");
        }
        return surroundings.search(content, query == null ? List.of() : List.of(text.split(" ")), category);
    }

    public List<SurroundingsMapPlaceDto> adopted() {
        return surroundings.overview(get());
    }

    public SurroundingsStateDto state() {
        SurroundingsModuleContentDto content = get();
        // before the states: a run that has ended has stored them
        boolean loading = loader.loading();
        return new SurroundingsStateDto().loading(loading).map(part(AreaPart.MAP, content))
                .places(part(AreaPart.PLACES, content));
    }

    private SurroundingsPartDto part(AreaPart part, SurroundingsModuleContentDto content) {
        MapArea area = area(content);
        AreaStore.State state = loader.state(part);
        SurroundingsPartDto dto = new SurroundingsPartDto()
                .loadedAt(utc(state.loadedAt()))
                .matchesPosition(area != null && area.key().equals(state.area()));
        if (!loader.offers(part)) {
            return dto.state(SurroundingsPartDto.StateEnum.SOURCE_NOT_CONFIGURED);
        }
        if (state.status() == null) {
            return dto.state(SurroundingsPartDto.StateEnum.NEVER_LOADED);
        }
        boolean retries = state.status() == AreaStore.Status.FAILED && content.getAutomaticUpdates() && area != null;
        return dto.checkedAt(utc(state.endedAt()))
                .error(state.error())
                .retryAt(retries ? utc(updates.retryAt(state)) : null)
                .state(switch (state.status()) {
                    case RUNNING -> SurroundingsPartDto.StateEnum.LOADING;
                    case FINISHED -> SurroundingsPartDto.StateEnum.FINISHED;
                    case FAILED -> SurroundingsPartDto.StateEnum.FAILED;
                });
    }

    /** Starts a load; see {@link AreaUpdates#ask}. */
    public SurroundingsStateDto update() {
        updates.ask(this::wish);
        return state();
    }

    private static OffsetDateTime utc(Instant instant) {
        return instant == null ? null : instant.truncatedTo(ChronoUnit.MILLIS).atOffset(ZoneOffset.UTC);
    }
}
