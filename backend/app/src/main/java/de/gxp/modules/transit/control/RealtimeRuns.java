package de.gxp.modules.transit.control;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

import com.google.transit.realtime.GtfsRealtime.TripDescriptor;
import com.google.transit.realtime.GtfsRealtime.TripUpdate;
import com.google.transit.realtime.GtfsRealtime.TripUpdate.StopTimeEvent;
import com.google.transit.realtime.GtfsRealtime.TripUpdate.StopTimeUpdate;

/** What GTFS-realtime trip updates say about the trips of a timetable. */
final class RealtimeRuns {

    /**
     * A delay outside these bounds (seconds, negative is early) is a fault of
     * the source: it reports trips as far too early, mostly before they start,
     * while vehicles really do leave a few minutes ahead of time.
     */
    private static final int EARLIEST = -5 * 60;
    private static final int LATEST = 12 * 60 * 60;

    private RealtimeRuns() {
    }

    /** Updates that do not fit the timetable are left out. */
    static Map<Departures.RunId, Departures.Run> of(StopTimetable timetable,
            Map<Departures.RunId, TripUpdate> updates) {
        Map<String, StopTimetable.Trip> trips = timetable.trips().stream()
                .collect(Collectors.toMap(StopTimetable.Trip::id, Function.identity()));
        Map<Departures.RunId, Departures.Run> runs = new HashMap<>();
        updates.forEach((id, update) -> {
            StopTimetable.Trip trip = trips.get(id.tripId());
            Departures.Run run = trip == null ? null : run(timetable, trip, update);
            if (run != null) {
                runs.put(id, run);
            }
        });
        return runs;
    }

    /**
     * {@code null} when the update is for another build of the feed, which its
     * route or a stop at a sequence gives away, or is of a kind not handled.
     */
    private static Departures.Run run(StopTimetable timetable, StopTimetable.Trip trip, TripUpdate update) {
        TripDescriptor descriptor = update.getTrip();
        if (descriptor.hasRouteId() && !descriptor.getRouteId().equals(trip.routeId())) {
            return null;
        }
        Map<Integer, StopTimetable.Call> calls = trip.calls().stream()
                .collect(Collectors.toMap(StopTimetable.Call::sequence, Function.identity()));
        Map<Integer, StopTimeUpdate> reported = new HashMap<>();
        Set<Integer> skipped = new HashSet<>();
        for (StopTimeUpdate stop : update.getStopTimeUpdateList()) {
            if (!stop.hasStopSequence()) {
                continue;
            }
            StopTimetable.Call call = calls.get(stop.getStopSequence());
            if (call == null || stop.hasStopId() && !stop.getStopId().equals(call.stopId())) {
                return null;
            }
            reported.put(call.sequence(), stop);
            if (stop.getScheduleRelationship() == StopTimeUpdate.ScheduleRelationship.SKIPPED) {
                skipped.add(call.sequence());
            }
        }
        switch (descriptor.getScheduleRelationship()) {
            case CANCELED, DELETED -> {
                return new Departures.Run(true, Map.of(), Set.of());
            }
            case SCHEDULED -> {
            }
            default -> {
                return null;
            }
        }
        // Only some stops are listed: all of those skipped is a cancellation when they
        // reach from the first stop to the last, else a part of the way that drops out.
        if (!skipped.isEmpty() && skipped.size() == reported.size()
                && skipped.contains(trip.calls().getFirst().sequence())
                && skipped.contains(trip.calls().getLast().sequence())) {
            return new Departures.Run(true, Map.of(), Set.of());
        }
        return new Departures.Run(false, delays(timetable, trip, reported), skipped);
    }

    /**
     * An update holds for its stop and those after it, up to the next one; a
     * skipped stop says nothing about time.
     */
    private static Map<Integer, Integer> delays(StopTimetable timetable, StopTimetable.Trip trip,
            Map<Integer, StopTimeUpdate> reported) {
        Map<Integer, Integer> delays = new HashMap<>();
        StopTimeUpdate last = null;
        for (StopTimetable.Call call : trip.calls()) {
            StopTimeUpdate own = reported.get(call.sequence());
            if (own != null && own.getScheduleRelationship() != StopTimeUpdate.ScheduleRelationship.SKIPPED) {
                last = own;
            }
            if (last == null || last.getScheduleRelationship() == StopTimeUpdate.ScheduleRelationship.NO_DATA) {
                continue;
            }
            // at the guests' stop it is the departure that counts, further on the arrival;
            // from an earlier stop, how late the vehicle left it
            boolean departure = last != own || timetable.stopIds().contains(call.stopId());
            StopTimeEvent first = departure ? last.getDeparture() : last.getArrival();
            StopTimeEvent second = departure ? last.getArrival() : last.getDeparture();
            StopTimeEvent event = first.hasDelay() ? first : second;
            if (event.hasDelay() && event.getDelay() >= EARLIEST && event.getDelay() <= LATEST) {
                delays.put(call.sequence(), event.getDelay());
            }
        }
        return delays;
    }
}
