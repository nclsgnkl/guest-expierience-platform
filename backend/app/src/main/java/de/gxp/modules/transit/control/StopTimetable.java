package de.gxp.modules.transit.control;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The trips calling at one stop: what is read from a feed, stored, and held in
 * memory to calculate departures.
 *
 * @param builtAt when the feed was built, epoch seconds; bounds how long it holds
 * @param stopIds the ids of the stored stop in this feed
 * @param stops   every stop the trips call at and the stored stop's own, by id
 */
record StopTimetable(String name, double lat, double lon, String timeZone, long builtAt, Set<String> stopIds,
        Map<String, Stop> stops, List<Service> services, List<Trip> trips) {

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
