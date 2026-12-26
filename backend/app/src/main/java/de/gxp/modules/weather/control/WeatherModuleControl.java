package de.gxp.modules.weather.control;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import de.gxp.api.model.WeatherForecastStatusDto;
import de.gxp.api.model.WeatherLiveDto;
import de.gxp.api.model.WeatherModuleContentDto;
import de.gxp.api.model.WeatherStationDto;
import de.gxp.api.model.WeatherStationHitDto;
import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.modulespi.HomeWidget;
import de.gxp.modulespi.LiveDataModule;
import de.gxp.modulespi.ModuleContentStore;
import de.gxp.modulespi.ModuleContext;
import de.gxp.modulespi.PropertyTimeZone;
import de.gxp.modulespi.RoomPlaces;
import de.gxp.modulespi.WidgetModule;
import jakarta.enterprise.context.ApplicationScoped;

/**
 * Control: the {@code weather} module, the forecast of one station of the
 * Deutscher Wetterdienst. No guest's request waits for a load.
 */
@ApplicationScoped
public class WeatherModuleControl implements LiveDataModule<WeatherModuleContentDto>,
        WidgetModule<WeatherModuleContentDto> {

    private static final int MIN_QUERY_LENGTH = 2;

    private final ModuleContentStore contents;
    private final StationCatalogue catalogue;
    private final ForecastStore forecasts;
    private final ForecastLoader loader;
    private final PropertyTimeZone property;

    WeatherModuleControl(ModuleContentStore contents, StationCatalogue catalogue, ForecastStore forecasts,
            ForecastLoader loader, PropertyTimeZone property) {
        this.contents = contents;
        this.catalogue = catalogue;
        this.forecasts = forecasts;
        this.loader = loader;
        this.property = property;
    }

    @Override
    public String key() {
        return "weather";
    }

    @Override
    public Class<WeatherModuleContentDto> contentClass() {
        return WeatherModuleContentDto.class;
    }

    @Override
    public int schemaVersion() {
        return 1;
    }

    /** The station stays on the box: guests only read the place. */
    @Override
    public Object guestView(WeatherModuleContentDto content, ModuleContext context) {
        return content.getStation() == null ? null : Map.of("place", content.getPlace());
    }

    @Override
    public Object liveData(WeatherModuleContentDto content, Map<String, String> filter, RoomPlaces places) {
        if (!filter.isEmpty()) {
            throw ApiErrors.badRequest("validation-failed", "the weather has no filter");
        }
        return forecast(content);
    }

    @Override
    public List<HomeWidget> widgets() {
        return List.of(new HomeWidget("forecast", Map.of("de", "Wetter heute", "en", "Weather today"), false));
    }

    /** The same answer: which hours to show moves on with the clock, also while the kiosk is offline. */
    @Override
    public Object widgetData(WeatherModuleContentDto content, String widget, Map<String, List<String>> values) {
        return forecast(content);
    }

    private WeatherLiveDto forecast(WeatherModuleContentDto content) {
        WeatherStationDto station = content.getStation();
        if (station == null) {
            return null;
        }
        ForecastLoader.View view = loader.view(station.getId(), this::storedStation);
        return Forecasts.answer(view.state(), view.loading(), station, property.timeZone(), Instant.now());
    }

    /** {@code null} without one. */
    private String storedStation() {
        WeatherStationDto station = get().getStation();
        return station == null ? null : station.getId();
    }

    public WeatherModuleContentDto get() {
        return contents.read(this).orElseGet(WeatherModuleContentDto::new);
    }

    public WeatherModuleContentDto replace(WeatherModuleContentDto content, String ifMatch) {
        validate(content);
        if (content.getPlace() != null) {
            content.setPlace(content.getPlace().strip());
        }
        contents.write(this, content, ifMatch);
        loader.stationStored(this::storedStation);
        return content;
    }

    /** Only looks: this starts no load. */
    public WeatherForecastStatusDto status() {
        String station = storedStation();
        // before the state: a run that has ended has stored it
        boolean loading = loader.loading();
        ForecastStore.State state = station == null ? ForecastStore.State.NONE : forecasts.state(station);
        return new WeatherForecastStatusDto()
                .loading(loading)
                .issuedAt(Forecasts.utc(state.issuedAt()))
                .checkedAt(Forecasts.utc(state.checkedAt()))
                .error(state.error());
    }

    /** The coordinates are the property's: they go into this answer and nowhere else, logs included. */
    public List<WeatherStationHitDto> search(String query, Double lat, Double lon) {
        boolean byName = query != null;
        if (byName ? lat != null || lon != null : lat == null || lon == null) {
            throw ApiErrors.badRequest("validation-failed", "either query or both lat and lon are required");
        }
        if (byName && query.strip().length() < MIN_QUERY_LENGTH) {
            throw ApiErrors.badRequest("validation-failed",
                    "query needs at least " + MIN_QUERY_LENGTH + " characters");
        }
        List<Stations.Station> stations = catalogue.stations();
        if (stations.isEmpty()) {
            throw ApiErrors.serviceUnavailable("weather-stations-unavailable",
                    "The list of stations cannot be loaded; try again later");
        }
        List<Stations.Hit> hits = byName ? Stations.named(stations, query) : Stations.nearest(stations, lat, lon);
        return hits.stream()
                .map(hit -> new WeatherStationHitDto()
                        .station(dto(hit.station()))
                        .distance(hit.kilometres()))
                .toList();
    }

    private static WeatherStationDto dto(Stations.Station station) {
        return new WeatherStationDto()
                .id(station.id())
                .name(station.name())
                .lat(station.lat())
                .lon(station.lon())
                .elevation(station.elevation());
    }

    /** The contract bounds the id's form, lengths and ranges; what it cannot express is checked here. */
    private static void validate(WeatherModuleContentDto content) {
        WeatherStationDto station = content.getStation();
        String place = content.getPlace();
        if ((station == null) != (place == null)) {
            throw ApiErrors.badRequest("validation-failed", "station and place are only stored together");
        }
        if (station != null) {
            requireLine("station.name", station.getName());
            requireLine("place", place);
        }
    }

    /** Control characters include U+0000, which PostgreSQL's jsonb cannot hold. */
    private static void requireLine(String field, String value) {
        if (value.isBlank()) {
            throw ApiErrors.badRequest("validation-failed", field + " must not be blank");
        }
        if (value.chars().anyMatch(Character::isISOControl)) {
            throw ApiErrors.badRequest("invalid-text",
                    field + " must be a single line without control characters");
        }
    }
}
