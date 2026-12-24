package de.gxp.modules.weather.control;

import java.time.Instant;

import de.gxp.api.model.WeatherHourDto;

/**
 * What the forecast says about the hour that begins at {@code time}; {@code null}
 * is unknown. Also the stored form.
 *
 * @param temperature   at {@code time}, in °C, as {@code wind}, in km/h
 * @param condition     during the hour, as the rest
 * @param precipitation the risk in percent
 * @param gust          in km/h
 */
record Hour(Instant time, Double temperature, WeatherHourDto.ConditionEnum condition, Integer precipitation,
        Double wind, Double gust) {

    static Hour unknown(Instant time) {
        return new Hour(time, null, null, null, null, null);
    }

    /** This hour, with what is unknown taken from the other one. */
    Hour or(Hour other) {
        return other == null ? this
                : new Hour(time,
                        temperature == null ? other.temperature : temperature,
                        condition == null ? other.condition : condition,
                        precipitation == null ? other.precipitation : precipitation,
                        wind == null ? other.wind : wind,
                        gust == null ? other.gust : gust);
    }
}
