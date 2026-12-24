package de.gxp.modules.weather.control;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

import de.gxp.api.model.WeatherHourDto;
import de.gxp.api.model.WeatherLiveDto;
import de.gxp.api.model.WeatherStationDto;
import de.gxp.api.model.WeatherSunDto;

/** Turns what is stored into what kiosks get, and a new run into what is stored. */
final class Forecasts {

    static final Duration MAX_AGE = Duration.ofHours(48);

    private static final Duration HOUR = Duration.ofHours(1);

    private Forecasts() {
    }

    static boolean current(ForecastStore.State state, Instant now) {
        // one from the future too: without the right time the box cannot tell which hour it is
        return state.issuedAt() != null
                && Duration.between(state.issuedAt(), now).abs().compareTo(MAX_AGE) <= 0;
    }

    /**
     * The hours of the new run, and before it those since local midnight that only
     * the stored forecast still knows: without them today's high and low are wrong.
     */
    static List<Hour> merged(MosmixFile.Run run, ForecastStore.State stored, ZoneId zone, Instant now) {
        return filled(run.hours(), current(stored, now) ? stored.hours() : List.of(), run.firstStep(),
                midnight(zone, now));
    }

    /** Whether the forecast begins only after local midnight, as the first one of a station does. */
    static boolean beginsLate(ForecastStore.State state, ZoneId zone, Instant now) {
        return current(state, now) && firstKnown(state.hours()).isAfter(midnight(zone, now));
    }

    /**
     * When the newest run was issued that knows the whole local day: the source
     * issues one every six hours from 03:00 UTC on, and its first step is an hour later.
     */
    static Instant issueBeforeMidnight(ZoneId zone, Instant now) {
        long hour = midnight(zone, now).minus(HOUR).getEpochSecond() / HOUR.toSeconds();
        return Instant.ofEpochSecond((hour - Math.floorMod(hour - 3, 6)) * HOUR.toSeconds());
    }

    /** The hours of the forecast, and before the first it knows those of an earlier run since local midnight. */
    static List<Hour> completed(ForecastStore.State state, MosmixFile.Run earlier, ZoneId zone, Instant now) {
        return filled(state.hours(), earlier.hours(), firstKnown(state.hours()), midnight(zone, now));
    }

    /** By its temperature: the hour before a run's first step has only the rest. */
    private static Instant firstKnown(List<Hour> hours) {
        return hours.stream().filter(hour -> hour.temperature() != null).map(Hour::time).findFirst()
                .orElse(Instant.MIN);
    }

    /** What the hours before {@code until} lack is taken from the older ones; all from {@code midnight} on. */
    private static List<Hour> filled(List<Hour> newer, List<Hour> older, Instant until, Instant midnight) {
        Map<Instant, Hour> hours = new TreeMap<>();
        newer.forEach(hour -> hours.put(hour.time(), hour));
        older.stream()
                .filter(hour -> hour.time().isBefore(until))
                .forEach(hour -> hours.merge(hour.time(), hour, Hour::or));
        return hours.values().stream().filter(hour -> !hour.time().isBefore(midnight)).toList();
    }

    static WeatherLiveDto answer(ForecastStore.State state, boolean loading, WeatherStationDto station, ZoneId zone,
            Instant now) {
        WeatherLiveDto answer = new WeatherLiveDto()
                .serverTime(utc(now))
                .timeZone(zone.getId())
                .loading(false);
        List<Hour> hours = current(state, now) ? unbroken(state.hours(), midnight(zone, now)) : List.of();
        if (hours.isEmpty()) {
            return answer.loading(loading).hours(null).sun(null);
        }
        LocalDate first = now.atZone(zone).toLocalDate();
        LocalDate last = hours.getLast().time().atZone(zone).toLocalDate();
        return answer
                .issuedAt(utc(state.issuedAt()))
                .hours(hours.stream().map(Forecasts::dto).toList())
                .sun(first.datesUntil(last.plusDays(1)).map(date -> sun(date, zone, station)).toList());
    }

    /** From the first full hour of the day to the last one known; what is missing between is unknown. */
    private static List<Hour> unbroken(List<Hour> hours, Instant midnight) {
        Map<Instant, Hour> known = new TreeMap<>();
        hours.forEach(hour -> known.put(hour.time(), hour));
        List<Hour> unbroken = new ArrayList<>();
        Instant last = hours.isEmpty() ? Instant.MIN : hours.getLast().time();
        for (Instant time = midnight; !time.isAfter(last); time = time.plus(HOUR)) {
            unbroken.add(known.getOrDefault(time, Hour.unknown(time)));
        }
        return unbroken;
    }

    /** The first full hour of the local day; a zone half an hour off begins it between two. */
    private static Instant midnight(ZoneId zone, Instant now) {
        Instant start = now.atZone(zone).toLocalDate().atStartOfDay(zone).toInstant();
        Instant hour = start.truncatedTo(ChronoUnit.HOURS);
        return hour.equals(start) ? hour : hour.plus(HOUR);
    }

    private static WeatherHourDto dto(Hour hour) {
        return new WeatherHourDto()
                .time(utc(hour.time()))
                .temperature(hour.temperature())
                .condition(hour.condition())
                .precipitation(hour.precipitation())
                .wind(hour.wind())
                .gust(hour.gust());
    }

    private static WeatherSunDto sun(LocalDate date, ZoneId zone, WeatherStationDto station) {
        SunTimes.Day day = SunTimes.on(date, zone, station.getLat(), station.getLon());
        return new WeatherSunDto().date(date).sunrise(utc(day.sunrise())).sunset(utc(day.sunset()));
    }

    static OffsetDateTime utc(Instant instant) {
        return instant == null ? null : instant.truncatedTo(ChronoUnit.MILLIS).atOffset(ZoneOffset.UTC);
    }
}
