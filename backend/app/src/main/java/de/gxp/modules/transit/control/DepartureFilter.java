package de.gxp.modules.transit.control;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import de.gxp.infrastructure.http.ApiErrors;

/**
 * What a guest narrows the departures to. It comes from the LAN, so nothing but
 * the filters of the screen passes.
 *
 * @param stops   keys of the stored stops to leave from
 * @param from    start time on the stop's wall clock, {@code null} for now
 * @param station where the trips have to get, {@code null} for anywhere
 * @param line    the only line to list, whatever its mode of transport,
 *                {@code null} for all
 */
record DepartureFilter(List<String> stops, LocalDateTime from, String station, String line) {

    static final int DAYS_AHEAD = 7;

    private static final Set<String> NAMES = Set.of("stops", "from", "to", "line");
    private static final Pattern HALF_HOUR = Pattern.compile("\\d{4}-\\d{2}-\\d{2}T\\d{2}:[03]0");

    /** The departures of these stops, not narrowed any further. */
    static DepartureFilter all(List<String> stops) {
        return new DepartureFilter(stops, null, null, null);
    }

    /**
     * @param configured the keys of the stored stops, the default first
     */
    static DepartureFilter of(Map<String, String> filter, List<String> configured) {
        if (!NAMES.containsAll(filter.keySet())) {
            throw invalid("filter knows stops, from, to and line");
        }
        String from = filter.get("from");
        return new DepartureFilter(stops(filter.get("stops"), configured),
                from == null ? null : time(from), filter.get("to"), filter.get("line"));
    }

    /** Only stored keys, each once, which also bounds their number. */
    private static List<String> stops(String value, List<String> configured) {
        if (value == null) {
            return configured.subList(0, 1);
        }
        List<String> keys = List.of(value.split(",", -1));
        if (!configured.containsAll(keys) || Set.copyOf(keys).size() < keys.size()) {
            throw invalid("stops must be keys of the stored stops, each once");
        }
        return keys;
    }

    /**
     * The start time as an instant, {@code null} without one. A time the clocks
     * skip counts as an hour later, one they repeat as its first occurrence.
     * Yesterday's is allowed: a kiosk may ask just after midnight.
     */
    Instant fromInstant(ZoneId zone, Instant now) {
        if (from == null) {
            return null;
        }
        LocalDate today = LocalDate.ofInstant(now, zone);
        LocalDate day = from.toLocalDate();
        if (day.isBefore(today.minusDays(1)) || day.isAfter(today.plusDays(DAYS_AHEAD))) {
            throw invalid("from is outside the coming " + DAYS_AHEAD + " days");
        }
        return from.atZone(zone).toInstant();
    }

    private static LocalDateTime time(String value) {
        if (HALF_HOUR.matcher(value).matches()) {
            try {
                return LocalDateTime.parse(value);
            } catch (DateTimeParseException e) {
                // no such date
            }
        }
        throw invalid("from must be a date and a full or half hour, yyyy-MM-ddTHH:mm");
    }

    private static RuntimeException invalid(String message) {
        return ApiErrors.badRequest("validation-failed", message);
    }
}
