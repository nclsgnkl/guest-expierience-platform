package de.gxp.modules.weather.control;

import java.util.List;
import java.util.Map;

import de.gxp.api.model.WeatherModuleContentDto;
import de.gxp.api.model.WeatherStationDto;
import de.gxp.api.model.WeatherStationHitDto;
import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.modulespi.ModuleContentStore;
import de.gxp.modulespi.ModuleContext;
import de.gxp.modulespi.SectionModule;
import jakarta.enterprise.context.ApplicationScoped;

/** Control: the {@code weather} module, the forecast of one station of the Deutscher Wetterdienst. */
@ApplicationScoped
public class WeatherModuleControl implements SectionModule<WeatherModuleContentDto> {

    private static final int MIN_QUERY_LENGTH = 2;

    private final ModuleContentStore contents;
    private final StationCatalogue catalogue;

    WeatherModuleControl(ModuleContentStore contents, StationCatalogue catalogue) {
        this.contents = contents;
        this.catalogue = catalogue;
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

    public WeatherModuleContentDto get() {
        return contents.read(this).orElseGet(WeatherModuleContentDto::new);
    }

    public WeatherModuleContentDto replace(WeatherModuleContentDto content) {
        validate(content);
        if (content.getPlace() != null) {
            content.setPlace(content.getPlace().strip());
        }
        contents.write(this, content);
        return content;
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
