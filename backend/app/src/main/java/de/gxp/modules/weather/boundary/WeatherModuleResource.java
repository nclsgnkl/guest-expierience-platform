package de.gxp.modules.weather.boundary;

import java.util.List;

import de.gxp.api.ManagerModuleWeatherApi;
import de.gxp.api.model.WeatherForecastStatusDto;
import de.gxp.api.model.WeatherModuleContentDto;
import de.gxp.api.model.WeatherStationHitDto;
import de.gxp.modules.weather.control.WeatherModuleControl;
import jakarta.annotation.security.RolesAllowed;

/** Boundary: manager access to the {@code weather} module. */
@RolesAllowed("admin")
public class WeatherModuleResource implements ManagerModuleWeatherApi {

    private final WeatherModuleControl weatherModuleControl;

    WeatherModuleResource(WeatherModuleControl weatherModuleControl) {
        this.weatherModuleControl = weatherModuleControl;
    }

    @Override
    public WeatherModuleContentDto getWeatherModuleContent() {
        return weatherModuleControl.get();
    }

    @Override
    public WeatherModuleContentDto updateWeatherModuleContent(WeatherModuleContentDto weatherModuleContentDto,
            String ifMatch) {
        return weatherModuleControl.replace(weatherModuleContentDto, ifMatch);
    }

    @Override
    public List<WeatherStationHitDto> searchWeatherStations(String query, Double lat, Double lon) {
        return weatherModuleControl.search(query, lat, lon);
    }

    @Override
    public WeatherForecastStatusDto getWeatherForecastStatus() {
        return weatherModuleControl.status();
    }
}
