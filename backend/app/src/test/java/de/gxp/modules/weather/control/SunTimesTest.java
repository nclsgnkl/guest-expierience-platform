package de.gxp.modules.weather.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class SunTimesTest {

    /** The times are those the U.S. Naval Observatory publishes. */
    @ParameterizedTest
    @CsvSource({
            "2026-06-21, Europe/Berlin,       52.52,  13.41, 04:43, 21:33",
            "2026-12-21, Europe/Berlin,       52.52,  13.41, 08:15, 15:54",
            // the day the clocks go forward
            "2026-03-29, Europe/Berlin,       48.14,  11.58, 06:58, 19:39",
            "2026-12-24, Australia/Sydney,   -33.87, 151.21, 05:42, 20:07",
            "2026-03-20, America/Guayaquil,   -0.18, -78.47, 06:18, 18:25",
            "2026-08-15, Atlantic/Reykjavik,  64.15, -21.94, 05:19, 21:43" })
    void agreesWithThePublishedTimes(LocalDate date, ZoneId zone, double lat, double lon, LocalTime sunrise,
            LocalTime sunset) {
        SunTimes.Day day = SunTimes.on(date, zone, lat, lon);

        assertClose(date.atTime(sunrise).atZone(zone).toInstant(), day.sunrise());
        assertClose(date.atTime(sunset).atZone(zone).toInstant(), day.sunset());
    }

    private static void assertClose(Instant published, Instant calculated) {
        assertTrue(Duration.between(published, calculated).abs().compareTo(Duration.ofMinutes(1)) <= 0,
                calculated + " instead of " + published);
    }

    @Test
    void thereAreNoneInThePolarDayAndNightNorAtThePole() {
        ZoneId zone = ZoneId.of("Europe/Oslo");
        for (LocalDate date : new LocalDate[] { LocalDate.of(2026, 6, 21), LocalDate.of(2026, 12, 21) }) {
            assertEquals(new SunTimes.Day(null, null), SunTimes.on(date, zone, 69.65, 18.96));
            assertNull(SunTimes.on(date, zone, 90, 0).sunrise());
            assertNull(SunTimes.on(date, zone, -90, 0).sunset());
        }
    }
}
