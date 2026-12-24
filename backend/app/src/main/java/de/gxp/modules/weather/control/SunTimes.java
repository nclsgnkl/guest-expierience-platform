package de.gxp.modules.weather.control;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;

/**
 * Sunrise and sunset by the equations of the NOAA solar calculator (after Meeus),
 * to the minute. Hills and the height of the place are not considered.
 */
final class SunTimes {

    /** Both {@code null} on a day without them. */
    record Day(Instant sunrise, Instant sunset) {
    }

    /** From the vertical: a flat horizon, refraction and the radius of the sun. */
    private static final double ZENITH = 90.833;
    private static final double MINUTES_PER_DAY = 1440;
    private static final double EPOCH_DAYS_TO_J2000 = 10_957.5;

    /** @param equationOfTime sundial minus clock, in minutes */
    private record Sun(double declination, double equationOfTime) {
    }

    private SunTimes() {
    }

    static Day on(LocalDate date, ZoneId zone, double lat, double lon) {
        Instant noon = date.atTime(LocalTime.NOON).atZone(zone).toInstant();
        return new Day(event(noon, lat, lon, -1), event(noon, lat, lon, 1));
    }

    /** @param side -1 before the sun is highest, 1 after */
    private static Instant event(Instant noon, double lat, double lon, int side) {
        Instant at = noon;
        // the sun moves on between noon and the event: look again where it is then
        for (int i = 0; i < 4; i++) {
            Sun sun = sun(at);
            double cosine = Math.cos(Math.toRadians(ZENITH))
                    / (Math.cos(Math.toRadians(lat)) * Math.cos(sun.declination()))
                    - Math.tan(Math.toRadians(lat)) * Math.tan(sun.declination());
            if (!(Math.abs(cosine) <= 1)) {
                return null;
            }
            double highest = minutesToHighest(noon, lon, sun.equationOfTime());
            double minutes = highest + side * 4 * Math.toDegrees(Math.acos(cosine));
            at = noon.plusMillis(Math.round(minutes * 60_000));
        }
        return at.plusSeconds(30).truncatedTo(ChronoUnit.MINUTES);
    }

    /** From local noon to when the sun is highest, at most half a day either way. */
    private static double minutesToHighest(Instant noon, double lon, double equationOfTime) {
        double utcMinutes = Math.floorMod(noon.getEpochSecond(), 86_400L) / 60.0;
        double solarMinutes = utcMinutes + equationOfTime + 4 * lon;
        double ahead = MINUTES_PER_DAY / 2 - solarMinutes;
        return ahead - MINUTES_PER_DAY * Math.rint(ahead / MINUTES_PER_DAY);
    }

    private static Sun sun(Instant at) {
        double t = (at.toEpochMilli() / 86_400_000.0 - EPOCH_DAYS_TO_J2000) / 36_525;
        double meanLongitude = Math.toRadians((280.46646 + t * (36_000.76983 + t * 0.0003032)) % 360);
        double anomaly = Math.toRadians(357.52911 + t * (35_999.05029 - 0.0001537 * t));
        double eccentricity = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
        double centre = Math.toRadians(Math.sin(anomaly) * (1.914602 - t * (0.004817 + 0.000014 * t))
                + Math.sin(2 * anomaly) * (0.019993 - 0.000101 * t)
                + Math.sin(3 * anomaly) * 0.000289);
        double node = Math.toRadians(125.04 - 1934.136 * t);
        double longitude = meanLongitude + centre - Math.toRadians(0.00569 + 0.00478 * Math.sin(node));
        double obliquity = Math.toRadians(23.4392911 - t * (0.0130042 + t * (0.00000016 - 0.000000504 * t))
                + 0.00256 * Math.cos(node));
        double y = Math.pow(Math.tan(obliquity / 2), 2);
        double equationOfTime = 4 * Math.toDegrees(y * Math.sin(2 * meanLongitude)
                - 2 * eccentricity * Math.sin(anomaly)
                + 4 * eccentricity * y * Math.sin(anomaly) * Math.cos(2 * meanLongitude)
                - 0.5 * y * y * Math.sin(4 * meanLongitude)
                - 1.25 * eccentricity * eccentricity * Math.sin(2 * anomaly));
        return new Sun(Math.asin(Math.sin(obliquity) * Math.sin(longitude)), equationOfTime);
    }
}
