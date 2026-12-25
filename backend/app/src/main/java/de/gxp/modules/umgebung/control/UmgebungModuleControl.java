package de.gxp.modules.umgebung.control;

import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import de.gxp.api.model.UmgebungAdditionDto;
import de.gxp.api.model.UmgebungBenefitDto;
import de.gxp.api.model.UmgebungCategoryCountDto;
import de.gxp.api.model.UmgebungExtrasDto;
import de.gxp.api.model.UmgebungLiveDto;
import de.gxp.api.model.UmgebungModuleContentDto;
import de.gxp.api.model.UmgebungOwnPlaceDto;
import de.gxp.api.model.UmgebungPartDto;
import de.gxp.api.model.UmgebungPlaceHitDto;
import de.gxp.api.model.UmgebungPositionDto;
import de.gxp.api.model.UmgebungRouteDto;
import de.gxp.api.model.UmgebungRouteLegDto;
import de.gxp.api.model.UmgebungRoutePointDto;
import de.gxp.api.model.UmgebungStateDto;
import de.gxp.api.model.UmgebungStopDto;
import de.gxp.api.model.UmgebungVanishedPlaceDto;
import de.gxp.api.model.UmgebungViewDto;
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
import jakarta.ws.rs.WebApplicationException;

/**
 * Control: the {@code umgebung} module, the places around the property, from map
 * data the box loads itself and from the manager. No request waits for a load.
 */
@ApplicationScoped
public class UmgebungModuleControl implements LiveDataModule<UmgebungModuleContentDto>,
        ImageModule<UmgebungModuleContentDto>, FileModule<UmgebungModuleContentDto>, NightlyModule {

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

    UmgebungModuleControl(ModuleContentStore contents, ModuleTexts texts, PropertyTimeZone property, AreaStore store,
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
        return "umgebung";
    }

    @Override
    public Class<UmgebungModuleContentDto> contentClass() {
        return UmgebungModuleContentDto.class;
    }

    @Override
    public int schemaVersion() {
        return 1;
    }

    /** What the manager wrote: only here can its texts be resolved. The places are in the live data. */
    @Override
    public Object guestView(UmgebungModuleContentDto content, ModuleContext context) {
        if (content.getPosition() == null) {
            return null;
        }
        Surroundings.Listing listing = surroundings.listing(content);
        LocalDate today = LocalDate.now(property.timeZone());
        Map<String, UmgebungExtrasDto> extras = new LinkedHashMap<>();
        listing.extras().forEach((id, extra) -> extras.put(id, resolved(extra, context, today)));
        return new UmgebungViewDto()
                .version(listing.version())
                .mapVersion(mapVersion(content, store.state(AreaPart.MAP)))
                .position(content.getPosition())
                .categories(content.getCategories().stream()
                        .map(category -> UmgebungViewDto.CategoriesEnum.fromValue(category.value())).toList())
                .signature(resolved(content.getSignature(), context))
                .extras(extras);
    }

    /** @param content with a position; {@code null} unless the map is that of its surroundings */
    private static String mapVersion(UmgebungModuleContentDto content, AreaStore.State map) {
        return area(content).key().equals(map.area())
                ? Long.toString(map.loadedAt().toEpochMilli(), Character.MAX_RADIX) : null;
    }

    /** The tiles of the map, by {@code z-x-y}; the version is the {@code mapVersion} of the guest view. */
    @Override
    public ModuleFile file(UmgebungModuleContentDto content, String version, String name) {
        Tile tile = Tile.named(name);
        if (tile == null || content.getPosition() == null) {
            return null;
        }
        AreaStore.State map = store.state(AreaPart.MAP);
        byte[] data = version.equals(mapVersion(content, map)) ? store.tile(tile, map.loadedAt()) : null;
        return data == null ? null : new ModuleFile(data, TILE_TYPE, true);
    }

    @Override
    public Set<Long> images(UmgebungModuleContentDto content) {
        return images(Stream.concat(content.getAdditions().stream().map(UmgebungAdditionDto::getExtras),
                content.getOwnPlaces().stream().map(UmgebungOwnPlaceDto::getExtras)));
    }

    @Override
    public Set<Long> guestImages(UmgebungModuleContentDto content) {
        return content.getPosition() == null ? Set.of()
                : images(surroundings.listing(content).extras().values().stream());
    }

    private static Set<Long> images(Stream<UmgebungExtrasDto> extras) {
        return extras.flatMap(extra -> extra.getImages().stream()).collect(Collectors.toSet());
    }

    private static UmgebungExtrasDto resolved(UmgebungExtrasDto extras, ModuleContext context, LocalDate today) {
        UmgebungBenefitDto benefit = extras.getBenefit();
        boolean over = benefit == null || benefit.getLastDay() != null && today.isAfter(benefit.getLastDay());
        return new UmgebungExtrasDto()
                .note(resolved(extras.getNote(), context))
                .images(extras.getImages())
                .recommended(extras.getRecommended())
                .partner(extras.getPartner())
                .link(extras.getLink())
                .benefit(over ? null : new UmgebungBenefitDto()
                        .offer(resolved(benefit.getOffer(), context))
                        .redemption(resolved(benefit.getRedemption(), context))
                        .lastDay(benefit.getLastDay()));
    }

    private static Map<String, String> resolved(Map<String, String> templates, ModuleContext context) {
        return templates.isEmpty() ? templates : context.resolve(templates);
    }

    @Override
    public Object liveData(UmgebungModuleContentDto content, Map<String, String> filter, RoomPlaces places) {
        if (!filter.isEmpty() && !filter.keySet().equals(ROUTE_FILTER)) {
            throw ApiErrors.badRequest("validation-failed", "filter knows stop and line, only together");
        }
        if (content.getPosition() == null) {
            return null;
        }
        // before the places: a run that has ended has stored them
        boolean loading = loader.loading(AreaPart.PLACES);
        Surroundings.Listing listing = surroundings.listing(content);
        return new UmgebungLiveDto()
                .loading(loading && !listing.imported())
                .loadedAt(utc(store.state(AreaPart.PLACES).loadedAt()))
                .timeZone(property.timeZone().getId())
                .places(listing.places())
                .stops(places.places().stream().map(stop -> stop(stop, content.getPosition())).toList())
                .route(filter.isEmpty() ? null : route(places.route(filter.get("stop"), filter.get("line"))));
    }

    private static UmgebungStopDto stop(OfferedPlace stop, UmgebungPositionDto position) {
        return new UmgebungStopDto().id(stop.id()).kind(stop.kind()).name(stop.name()).lat(stop.lat()).lon(stop.lon())
                .distance(Surroundings.metres(position, stop.lat(), stop.lon())).lines(stop.routes());
    }

    private static UmgebungRouteDto route(OfferedRoute route) {
        return route == null ? null : new UmgebungRouteDto()
                .points(route.points().stream().map(point -> new UmgebungRoutePointDto()
                        .name(point.name()).lat(point.lat()).lon(point.lon()).only(point.only())).toList())
                .here(route.here())
                .legs(route.legs().stream()
                        .map(leg -> new UmgebungRouteLegDto().from(leg.from()).to(leg.to())).toList())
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
        UmgebungModuleContentDto content = get();
        Set<String> kept = new HashSet<>(content.getHiddenPlaces());
        content.getAdditions().forEach(addition -> kept.add(addition.getPlace()));
        return new AreaUpdates.Wish(area(content), content.getAutomaticUpdates(), kept);
    }

    /** {@code null} without a position. */
    private static MapArea area(UmgebungModuleContentDto content) {
        UmgebungPositionDto position = content.getPosition();
        return position == null ? null : MapArea.around(position.getLat(), position.getLon());
    }

    public UmgebungModuleContentDto get() {
        return contents.read(this).orElseGet(() -> ContentRules.complete(new UmgebungModuleContentDto()));
    }

    /** {@code null} as well when it cannot be read: replacing it is then the only way out. */
    private UmgebungModuleContentDto stored() {
        try {
            return contents.read(this).orElse(null);
        } catch (WebApplicationException e) {
            return null;
        }
    }

    public UmgebungModuleContentDto replace(UmgebungModuleContentDto content) {
        ContentRules.complete(content);
        ContentRules.validate(content, texts);
        surroundings.requireEachPlaceOnce(content, stored());
        contents.write(this, content);
        updates.check(this::wish);
        return content;
    }

    public List<UmgebungPlaceHitDto> search(String query) {
        String text = Place.searchable(query);
        if (text.length() < MIN_QUERY_LENGTH) {
            throw ApiErrors.badRequest("validation-failed",
                    "query needs at least " + MIN_QUERY_LENGTH + " letters or digits");
        }
        UmgebungModuleContentDto content = get();
        if (store.state(AreaPart.PLACES).loadedAt() == null) {
            throw ApiErrors.serviceUnavailable("umgebung-places-missing", "No places are loaded yet");
        }
        return surroundings.search(content, List.of(text.split(" ")));
    }

    public List<UmgebungCategoryCountDto> counts() {
        UmgebungModuleContentDto content = get();
        boolean known = content.getPosition() != null && store.state(AreaPart.PLACES).loadedAt() != null;
        List<String> categories = Arrays.stream(UmgebungCategoryCountDto.CategoryEnum.values())
                .map(UmgebungCategoryCountDto.CategoryEnum::value).toList();
        Map<String, Integer> counts = known ? surroundings.counts(content, categories) : Map.of();
        return categories.stream().map(category -> new UmgebungCategoryCountDto()
                .category(UmgebungCategoryCountDto.CategoryEnum.fromValue(category))
                .count(known ? counts.getOrDefault(category, 0) : null)).toList();
    }

    public List<UmgebungVanishedPlaceDto> vanished() {
        UmgebungModuleContentDto content = get();
        return store.state(AreaPart.PLACES).loadedAt() == null ? List.of() : surroundings.vanished(content);
    }

    public UmgebungStateDto state() {
        UmgebungModuleContentDto content = get();
        // before the states: a run that has ended has stored them
        boolean loading = loader.loading();
        return new UmgebungStateDto().loading(loading).map(part(AreaPart.MAP, content))
                .places(part(AreaPart.PLACES, content));
    }

    private UmgebungPartDto part(AreaPart part, UmgebungModuleContentDto content) {
        MapArea area = area(content);
        AreaStore.State state = loader.state(part);
        UmgebungPartDto dto = new UmgebungPartDto()
                .loadedAt(utc(state.loadedAt()))
                .matchesPosition(area != null && area.key().equals(state.area()));
        if (!loader.offers(part)) {
            return dto.state(UmgebungPartDto.StateEnum.SOURCE_NOT_CONFIGURED);
        }
        if (state.status() == null) {
            return dto.state(UmgebungPartDto.StateEnum.NEVER_LOADED);
        }
        boolean retries = state.status() == AreaStore.Status.FAILED && content.getAutomaticUpdates() && area != null;
        return dto.checkedAt(utc(state.endedAt()))
                .error(state.error())
                .retryAt(retries ? utc(updates.retryAt(state)) : null)
                .state(switch (state.status()) {
                    case RUNNING -> UmgebungPartDto.StateEnum.LOADING;
                    case FINISHED -> UmgebungPartDto.StateEnum.FINISHED;
                    case FAILED -> UmgebungPartDto.StateEnum.FAILED;
                });
    }

    /** Starts a load; see {@link AreaUpdates#ask}. */
    public UmgebungStateDto update() {
        updates.ask(this::wish);
        return state();
    }

    private static OffsetDateTime utc(Instant instant) {
        return instant == null ? null : instant.truncatedTo(ChronoUnit.MILLIS).atOffset(ZoneOffset.UTC);
    }
}
