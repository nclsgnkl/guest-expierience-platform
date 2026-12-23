package de.gxp.modules.transit.control;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import de.gxp.infrastructure.http.ApiErrors;

/**
 * What a guest narrows the departures to. It comes from the LAN, so nothing but
 * the two filters of the screen passes.
 *
 * @param from    start time on the stop's wall clock, {@code null} for now
 * @param station where the trips have to get, {@code null} for anywhere
 */
record DepartureFilter(LocalDateTime from, String station) {

    static final DepartureFilter NONE = new DepartureFilter(null, null);
    static final int DAYS_AHEAD = 7;

    private static final Set<String> NAMES = Set.of("from", "to");
    private static final Pattern HALF_HOUR = Pattern.compile("\\d{4}-\\d{2}-\\d{2}T\\d{2}:[03]0");

    static DepartureFilter of(Map<String, String> filter) {
        if (!NAMES.containsAll(filter.keySet())) {
            throw invalid("filter knows from and to");
        }
        String from = filter.get("from");
        return new DepartureFilter(from == null ? null : time(from), filter.get("to"));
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
