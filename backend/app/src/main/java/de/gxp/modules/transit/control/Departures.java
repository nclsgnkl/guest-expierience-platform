package de.gxp.modules.transit.control;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;

import de.gxp.api.model.TransitCallDto;
import de.gxp.api.model.TransitDepartureDto;
import de.gxp.api.model.TransitLiveDto;

/** The coming departures of a {@link StopTimetable}, as the screen gets them. */
final class Departures {

    /** One trip on one service day. */
    record RunId(String tripId, LocalDate serviceDay) {
    }

    /**
     * What realtime says about a run.
     *
     * @param delays  seconds late by stop sequence, 0 for reported on schedule; of a
     *                call without one nothing is known and the timetable holds
     * @param skipped the sequences it passes without stopping
     */
    record Run(boolean cancelled, Map<Integer, Integer> delays, Set<Integer> skipped) {

        static final Run AS_PLANNED = new Run(false, Map.of(), Set.of());
    }

    private record Boarding(StopTimetable.Trip trip, int index, Instant dayStart, Run run, boolean cancelled,
            Instant scheduled, Instant expected) {
    }

    static final Duration MAX_FEED_AGE = Duration.ofDays(30);
    private static final Duration PAST_TOLERANCE = Duration.ofSeconds(30);
    /** A trip that started the day before yesterday can still call after midnight twice over. */
    private static final int DAYS_BACK = 2;
    private static final int DAYS_AHEAD = 7;
    /** Of those still to come; the ones that left early are listed on top. */
    private static final int MAX_DEPARTURES = 30;

    private Departures() {
    }

    /**
     * Without a timetable, or with one older than 30 days, the answer has no
     * {@code asOf}: there is nothing to show.
     */
    static TransitLiveDto at(StopTimetable timetable, Map<RunId, Run> realtime, Instant now) {
        OffsetDateTime serverTime = now.truncatedTo(ChronoUnit.MILLIS).atOffset(ZoneOffset.UTC);
        TransitLiveDto live = new TransitLiveDto().serverTime(serverTime);
        if (!holds(timetable, now)) {
            return live;
        }
        ZoneId zone = ZoneId.of(timetable.timeZone());
        Instant earliest = now.minus(PAST_TOLERANCE);
        List<Boarding> boardings = boardings(timetable, realtime, zone, now, earliest);
        boardings.sort(Comparator.comparing(Boarding::expected).thenComparing(Boarding::scheduled)
                .thenComparing(boarding -> boarding.trip().id()));
        long left = boardings.stream().filter(boarding -> boarding.expected().isBefore(earliest)).count();
        return live
                .asOf(serverTime)
                .timeZone(timetable.timeZone())
                .departures(new ArrayList<>(boardings.stream()
                        .limit(left + MAX_DEPARTURES)
                        .map(boarding -> departure(timetable, boarding, zone))
                        .toList()));
    }

    /** Whether the timetable has a departure planned between the two instants. */
    static boolean leavesBetween(StopTimetable timetable, Instant now, Instant from, Instant to) {
        return holds(timetable, now)
                && boardings(timetable, Map.of(), ZoneId.of(timetable.timeZone()), now, from).stream()
                        .anyMatch(boarding -> !boarding.scheduled().isAfter(to));
    }

    private static boolean holds(StopTimetable timetable, Instant now) {
        return timetable != null && now.isBefore(Instant.ofEpochSecond(timetable.builtAt()).plus(MAX_FEED_AGE));
    }

    /** Those whose planned or expected time, whichever is later, is not before {@code earliest}. */
    private static List<Boarding> boardings(StopTimetable timetable, Map<RunId, Run> realtime, ZoneId zone,
            Instant now, Instant earliest) {
        LocalDate today = LocalDate.ofInstant(now, zone);
        List<Boarding> boardings = new ArrayList<>();
        for (int offset = -DAYS_BACK; offset <= DAYS_AHEAD; offset++) {
            LocalDate day = today.plusDays(offset);
            // GTFS counts from noon minus 12 hours, which is not midnight when the clocks change
            Instant dayStart = day.atTime(LocalTime.NOON).atZone(zone).toInstant().minus(Duration.ofHours(12));
            boolean[] running = new boolean[timetable.services().size()];
            for (int i = 0; i < running.length; i++) {
                running[i] = timetable.services().get(i).runsOn(day);
            }
            for (StopTimetable.Trip trip : timetable.trips()) {
                if (!running[trip.service()]) {
                    continue;
                }
                Run run = realtime.getOrDefault(new RunId(trip.id(), day), Run.AS_PLANNED);
                // never from the last call: nothing departs there
                for (int i = 0; i < trip.calls().size() - 1; i++) {
                    StopTimetable.Call call = trip.calls().get(i);
                    // of calls at two platforms in a row, the one that leaves the stop counts
                    if (!timetable.stopIds().contains(call.stopId()) || !call.pickup() || call.departure() < 0
                            || timetable.stopIds().contains(trip.calls().get(i + 1).stopId())) {
                        continue;
                    }
                    Instant scheduled = dayStart.plusSeconds(call.departure());
                    // a trip that serves nothing further on does not leave from here either
                    boolean cancelled = run.cancelled() || run.skipped().contains(call.sequence())
                            || lastServed(trip, i, run) == i;
                    Instant expected = cancelled ? scheduled : expected(scheduled, run, call);
                    // an early one stays until the time it was planned for
                    if (!expected.isBefore(earliest) || !scheduled.isBefore(earliest)) {
                        boardings.add(new Boarding(trip, i, dayStart, run, cancelled, scheduled, expected));
                    }
                }
            }
        }
        return boardings;
    }

    private static TransitDepartureDto departure(StopTimetable timetable, Boarding boarding, ZoneId zone) {
        StopTimetable.Trip trip = boarding.trip();
        List<StopTimetable.Call> calls = trip.calls();
        StopTimetable.Stop here = timetable.stops().get(calls.get(boarding.index()).stopId());
        int planned = calls.size() - 1;
        int served = lastServed(trip, boarding.index(), boarding.run());
        // with nothing left the departure is cancelled, and says where it would have gone
        int last = served == boarding.index() ? planned : served;
        TransitDepartureDto departure = new TransitDepartureDto()
                .id(trip.id() + "|" + boarding.scheduled())
                .line(trip.line())
                .mode(trip.mode())
                .destination(name(timetable, calls.get(last)))
                .destinationStation(station(timetable, calls.get(last)))
                .scheduled(time(boarding.scheduled(), zone))
                .expected(time(boarding.expected(), zone))
                .realtime(boarding.run().delays().containsKey(calls.get(boarding.index()).sequence()))
                .cancelled(boarding.cancelled())
                .endsEarly(!boarding.cancelled() && last < planned)
                .platform(here == null || here.platform().isEmpty() ? null : here.platform());
        for (StopTimetable.Call call : calls.subList(boarding.index() + 1, calls.size())) {
            int arrival = call.arrival() >= 0 ? call.arrival() : call.departure();
            if (arrival >= 0 && !boarding.run().skipped().contains(call.sequence())) {
                Instant scheduled = boarding.dayStart().plusSeconds(arrival);
                departure.getStops().add(new TransitCallDto()
                        .name(name(timetable, call))
                        .station(station(timetable, call))
                        .scheduled(time(scheduled, zone))
                        .time(time(expected(scheduled, boarding.run(), call), zone)));
            }
        }
        return departure;
    }

    /** The last call after {@code from} the run does not skip, else {@code from}. */
    private static int lastServed(StopTimetable.Trip trip, int from, Run run) {
        int last = trip.calls().size() - 1;
        while (last > from && run.skipped().contains(trip.calls().get(last).sequence())) {
            last--;
        }
        return last;
    }

    private static Instant expected(Instant scheduled, Run run, StopTimetable.Call call) {
        return scheduled.plusSeconds(run.delays().getOrDefault(call.sequence(), 0));
    }

    private static String name(StopTimetable timetable, StopTimetable.Call call) {
        StopTimetable.Stop stop = timetable.stops().get(call.stopId());
        return stop == null ? "" : stop.name();
    }

    private static String station(StopTimetable timetable, StopTimetable.Call call) {
        StopTimetable.Stop stop = timetable.stops().get(call.stopId());
        return stop == null || stop.parent().isEmpty() ? call.stopId() : stop.parent();
    }

    private static OffsetDateTime time(Instant instant, ZoneId zone) {
        return instant.atZone(zone).toOffsetDateTime();
    }
}
