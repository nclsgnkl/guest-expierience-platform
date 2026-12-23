package de.gxp.modules.transit.control;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The trips calling at the stored stops: what is read from a feed, stored, and
 * held in memory to calculate departures. Each trip is in it once.
 *
 * @param builtAt   when the feed was built, epoch seconds; bounds how long it holds
 * @param platforms the ids in this feed of each stored stop the timetable has
 *                  data for, by stop key, in the stored order; an id belongs to
 *                  one stop only
 * @param stops     every stop the trips call at and the stored stops' own, by id
 */
record StopTimetable(String timeZone, long builtAt, Map<String, Set<String>> platforms, Map<String, Stop> stops,
        List<Service> services, List<Trip> trips) {

    /**
     * @param resolved the ids of each of the stored stops, empty for an unknown one
     * @return {@link #platforms()}: a platform two stops claim is the earlier one's
     */
    static Map<String, Set<String>> platforms(List<String> keys, List<Set<String>> resolved) {
        Map<String, Set<String>> platforms = new LinkedHashMap<>();
        Set<String> claimed = new HashSet<>();
        for (int i = 0; i < keys.size(); i++) {
            if (!resolved.get(i).isEmpty()) {
                Set<String> own = new HashSet<>(resolved.get(i));
                own.removeAll(claimed);
                claimed.addAll(own);
                platforms.put(keys.get(i), own);
            }
        }
        return platforms;
    }

    /** The key of the stored stop each of the ids in {@link #platforms()} is one of. */
    Map<String, String> owners() {
        Map<String, String> owners = new HashMap<>();
        platforms.forEach((key, ids) -> ids.forEach(id -> owners.put(id, key)));
        return owners;
    }

    /**
     * Whether departures can be told for the stored stop: not for one the feed
     * does not know, nor for one whose platforms all belong to earlier stops.
     */
    boolean serves(String key) {
        return !platforms.getOrDefault(key, Set.of()).isEmpty();
    }

    /**
     * @param lat    {@code NaN} when the feed gives no position
     * @param parent the station's id, empty without one
     */
    record Stop(String name, String platform, double lat, double lon, String parent) {
    }

    /**
     * The days a trip runs; dates as epoch days.
     *
     * @param weekdays bit 0 is Monday
     */
    record Service(String id, int weekdays, long start, long end, Set<Long> added, Set<Long> removed) {

        boolean runsOn(LocalDate date) {
            long day = date.toEpochDay();
            if (removed.contains(day)) {
                return false;
            }
            return added.contains(day) || day >= start && day <= end
                    && (weekdays & 1 << date.getDayOfWeek().ordinal()) != 0;
        }
    }

    /**
     * @param service index into {@link StopTimetable#services()}
     * @param calls   in travel order
     */
    record Trip(String id, String routeId, String line, String mode, int service, List<Call> calls) {
    }

    /**
     * Times are seconds into the service day, past 24 hours for the night after;
     * -1 when the feed gives none.
     *
     * @param pickup whether one may board here
     */
    record Call(int sequence, String stopId, int arrival, int departure, boolean pickup) {
    }
}
