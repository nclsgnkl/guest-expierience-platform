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
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import de.gxp.api.model.TransitCallDto;
import de.gxp.api.model.TransitDepartureDto;
import de.gxp.api.model.TransitDestinationDto;
import de.gxp.api.model.TransitLiveDto;
import de.gxp.api.model.TransitStopDto;
import de.gxp.api.model.TransitStopLinesDto;
import de.gxp.api.model.TransitWidgetDepartureDto;
import de.gxp.api.model.TransitWidgetDto;

/** The coming departures of a {@link StopTimetable}, as the screen gets them. */
final class Departures {

    /** One trip on one service day. */
    record RunId(String tripId, LocalDate serviceDay) {
    }

    /**
     * What realtime says about a run.
     *
     * @param departures seconds late on leaving by stop sequence, 0 for reported on
     *                   schedule; of a call without one nothing is known and the
     *                   timetable holds
     * @param arrivals   the same on getting there
     * @param skipped    the sequences it passes without stopping
     */
    record Run(boolean cancelled, Map<Integer, Integer> departures, Map<Integer, Integer> arrivals,
            Set<Integer> skipped) {

        static final Run AS_PLANNED = new Run(false, Map.of(), Map.of(), Set.of());
    }

    /** @param stop key of the stored stop it leaves from */
    record Boarding(String stop, StopTimetable.Trip trip, int index, Instant dayStart, Run run, boolean cancelled,
            Instant scheduled, Instant expected) {
    }

    /**
     * Everything still to come at all stops in the days a guest can ask about;
     * computed once for all guests.
     *
     * @param zone      {@code null} when there is nothing to show
     * @param departing ordered by expected time
     * @param ends      where the trips of each stop end: the names by station
     * @param lines     the lines of each stop with any, in natural order
     * @param reaching  the lines that get from each stop to the stations in
     *                  {@code ends}, whichever stop those are of: by station
     */
    record Board(StopTimetable timetable, ZoneId zone, List<Boarding> departing,
            Map<String, Map<String, Set<String>>> ends, Map<String, List<String>> lines,
            Map<String, Map<String, Set<String>>> reaching) {

        private static final Board NOTHING = new Board(null, null, List.of(), Map.of(), Map.of(), Map.of());
    }

    static final Duration MAX_FEED_AGE = Duration.ofDays(30);
    private static final Duration PAST_TOLERANCE = Duration.ofSeconds(30);
    /** A trip that started the day before yesterday can still call after midnight twice over. */
    static final int DAYS_BACK = 2;
    /** The last day a guest can start from, and the night after it. */
    static final int DAYS_AHEAD = DepartureFilter.DAYS_AHEAD + 1;
    /** Of those still to come; the ones that left early are listed on top. */
    private static final int MAX_DEPARTURES = 30;
    private static final int WIDGET_DEPARTURES = 3;
    private static final Comparator<String> COMPLETEST = Comparator.comparingInt(String::length).reversed()
            .thenComparing(Comparator.naturalOrder());
    private static final Pattern NUMBER = Pattern.compile("\\d+");
    /** Lines: 2 before 10. */
    private static final Comparator<String> NATURAL = Comparator.<String, String>comparing(line -> NUMBER.matcher(line)
            // numbers of equal width compare as text
            .replaceAll(number -> "0".repeat(Math.max(0, 10 - number.group().length())) + number.group()))
            .thenComparing(Comparator.naturalOrder());

    private Departures() {
    }

    /** Without a timetable, or with one older than 30 days, there is nothing to show. */
    static Board board(StopTimetable timetable, Map<RunId, Run> realtime, Instant now) {
        if (!holds(timetable, now)) {
            return Board.NOTHING;
        }
        ZoneId zone = ZoneId.of(timetable.timeZone());
        List<Boarding> boardings = boardings(timetable, realtime, zone, now, now.minus(PAST_TOLERANCE));
        boardings.sort(Comparator.comparing(Boarding::expected).thenComparing(Boarding::scheduled)
                .thenComparing(boarding -> boarding.trip().id()));
        Map<String, Map<String, Set<String>>> ends = ends(timetable, boardings);
        return new Board(timetable, zone, boardings, ends, lines(boardings), reaching(timetable, boardings, ends));
    }

    /**
     * What a guest gets of the board; nothing to show has no {@code asOf}.
     *
     * @param configured the keys of the stored stops
     */
    static TransitLiveDto answer(Board board, List<String> configured, DepartureFilter filter, Instant now) {
        OffsetDateTime serverTime = now.truncatedTo(ChronoUnit.MILLIS).atOffset(ZoneOffset.UTC);
        TransitLiveDto live = new TransitLiveDto()
                .serverTime(serverTime)
                .stops(new ArrayList<>(configured.stream()
                        .map(key -> new TransitStopLinesDto()
                                .key(key)
                                .lines(lacksData(board, List.of(key))
                                        ? null
                                        : board.lines().getOrDefault(key, List.of())))
                        .toList()));
        if (board.zone() == null || filter.stops().stream().noneMatch(board.timetable()::serves)) {
            return live;
        }
        Instant gone = now.minus(PAST_TOLERANCE);
        Instant from = filter.fromInstant(board.zone(), now);
        Instant earliest = from == null || from.isBefore(gone) ? gone : from;
        Set<String> stops = Set.copyOf(filter.stops());
        List<Boarding> wanted = board.departing().stream()
                .filter(boarding -> stops.contains(boarding.stop()))
                .filter(boarding -> notBefore(boarding.scheduled(), boarding.expected(), earliest))
                .filter(boarding -> filter.line() == null || filter.line().equals(boarding.trip().line()))
                .filter(boarding -> filter.station() == null
                        || reaches(board.timetable(), boarding, filter.station()))
                .toList();
        long left = wanted.stream().filter(boarding -> boarding.expected().isBefore(gone)).count();
        return live
                .asOf(serverTime)
                .timeZone(board.timetable().timeZone())
                .destinations(destinations(board, filter.stops()))
                .departures(new ArrayList<>(wanted.stream()
                        .limit(left + MAX_DEPARTURES)
                        .map(boarding -> departure(board.timetable(), boarding, board.zone()))
                        .toList()));
    }

    /**
     * What the widget shows of one stop; without data it has no departures.
     *
     * @param planned a board without realtime
     * @param lines   only these, all when empty
     */
    static TransitWidgetDto widget(Board planned, TransitStopDto stop, Set<String> lines, Instant now) {
        String key = TimetableStore.key(stop);
        TransitWidgetDto widget = new TransitWidgetDto()
                .serverTime(now.truncatedTo(ChronoUnit.MILLIS).atOffset(ZoneOffset.UTC))
                .stop(stop.getName())
                .stopKey(key);
        if (lacksData(planned, List.of(key))) {
            return widget;
        }
        Instant gone = now.minus(PAST_TOLERANCE);
        return widget
                .timeZone(planned.timetable().timeZone())
                .departures(planned.departing().stream()
                        .filter(boarding -> boarding.stop().equals(key))
                        .filter(boarding -> lines.isEmpty() || lines.contains(boarding.trip().line()))
                        // the board may be some seconds old
                        .filter(boarding -> !boarding.scheduled().isBefore(gone))
                        .limit(WIDGET_DEPARTURES)
                        .map(boarding -> new TransitWidgetDepartureDto()
                                .line(boarding.trip().line())
                                .destination(name(planned.timetable(), end(boarding)))
                                .scheduled(time(boarding.scheduled(), planned.zone())))
                        .toList());
    }

    /** The lines in natural order, each with those of the stops it leaves from. */
    static Map<String, List<String>> stopsByLine(Board board, List<String> stops) {
        Map<String, List<String>> byLine = new TreeMap<>(NATURAL);
        for (String stop : stops) {
            board.lines().getOrDefault(stop, List.of())
                    .forEach(line -> byLine.computeIfAbsent(line, key -> new ArrayList<>()).add(stop));
        }
        return byLine;
    }

    /** Whether one of the stops has no data, so that a load could still bring it some. */
    static boolean lacksData(Board board, List<String> stops) {
        return board.zone() == null || !stops.stream().allMatch(board.timetable()::serves);
    }

    /** The unfiltered answer for all stops of the timetable, computed afresh. */
    static TransitLiveDto at(StopTimetable timetable, Map<RunId, Run> realtime, Instant now) {
        List<String> stops = timetable == null ? List.of() : List.copyOf(timetable.platforms().keySet());
        return answer(board(timetable, realtime, now), stops, DepartureFilter.all(stops), now);
    }

    /** Whether the timetable has a departure planned between the two instants. */
    static boolean leavesBetween(StopTimetable timetable, Instant now, Instant from, Instant to) {
        return holds(timetable, now)
                && boardings(timetable, Map.of(), ZoneId.of(timetable.timeZone()), now, from).stream()
                        .anyMatch(boarding -> !boarding.scheduled().isAfter(to));
    }

    static boolean holds(StopTimetable timetable, Instant now) {
        return timetable != null && holds(Instant.ofEpochSecond(timetable.builtAt()), now);
    }

    /** @param builtAt {@code null} without a timetable */
    static boolean holds(Instant builtAt, Instant now) {
        return builtAt != null && now.isBefore(builtAt.plus(MAX_FEED_AGE));
    }

    /** Those whose planned or expected time, whichever is later, is not before {@code earliest}. */
    private static List<Boarding> boardings(StopTimetable timetable, Map<RunId, Run> realtime, ZoneId zone,
            Instant now, Instant earliest) {
        LocalDate today = LocalDate.ofInstant(now, zone);
        Map<String, String> owners = timetable.owners();
        List<Boarding> boardings = new ArrayList<>();
        for (int offset = -DAYS_BACK; offset <= DAYS_AHEAD; offset++) {
            LocalDate day = today.plusDays(offset);
            Instant dayStart = dayStart(day, zone);
            boolean[] running = running(timetable, day);
            for (StopTimetable.Trip trip : timetable.trips()) {
                if (!running[trip.service()]) {
                    continue;
                }
                Run run = realtime.getOrDefault(new RunId(trip.id(), day), Run.AS_PLANNED);
                // never from the last call: nothing departs there
                for (int i = 0; i < trip.calls().size() - 1; i++) {
                    StopTimetable.Call call = trip.calls().get(i);
                    String stop = owners.get(call.stopId());
                    // of calls at two platforms in a row, the one that leaves the stop counts
                    if (stop == null || !call.pickup() || call.departure() < 0
                            || stop.equals(owners.get(trip.calls().get(i + 1).stopId()))) {
                        continue;
                    }
                    Instant scheduled = dayStart.plusSeconds(call.departure());
                    // a trip that serves nothing further on does not leave from here either
                    boolean cancelled = run.cancelled() || run.skipped().contains(call.sequence())
                            || lastServed(trip, i, run) == i;
                    Instant expected = cancelled ? scheduled : expected(scheduled, run.departures(), call);
                    if (notBefore(scheduled, expected, earliest)) {
                        boardings.add(new Boarding(stop, trip, i, dayStart, run, cancelled, scheduled, expected));
                    }
                }
            }
        }
        return boardings;
    }

    /** GTFS counts from noon minus 12 hours, which is not midnight when the clocks change. */
    static Instant dayStart(LocalDate day, ZoneId zone) {
        return day.atTime(LocalTime.NOON).atZone(zone).toInstant().minus(Duration.ofHours(12));
    }

    /** Which of the services run on the day, by index. */
    static boolean[] running(StopTimetable timetable, LocalDate day) {
        boolean[] running = new boolean[timetable.services().size()];
        for (int i = 0; i < running.length; i++) {
            running[i] = timetable.services().get(i).runsOn(day);
        }
        return running;
    }

    /** An early one stays until the time it was planned for. */
    private static boolean notBefore(Instant scheduled, Instant expected, Instant earliest) {
        return !expected.isBefore(earliest) || !scheduled.isBefore(earliest);
    }

    /** Where the trip ends, as far as it is served. */
    private static StopTimetable.Call end(Boarding boarding) {
        StopTimetable.Trip trip = boarding.trip();
        int served = lastServed(trip, boarding.index(), boarding.run());
        // with nothing left the departure is cancelled, and says where it would have gone
        return trip.calls().get(served == boarding.index() ? trip.calls().size() - 1 : served);
    }

    /** The calls after the boarding that have a time and are not passed. */
    private static Stream<StopTimetable.Call> way(Boarding boarding) {
        return plannedWay(boarding).filter(call -> !boarding.run().skipped().contains(call.sequence()));
    }

    private static Stream<StopTimetable.Call> plannedWay(Boarding boarding) {
        List<StopTimetable.Call> calls = boarding.trip().calls();
        return calls.subList(boarding.index() + 1, calls.size()).stream().filter(call -> arrival(call) >= 0);
    }

    static int arrival(StopTimetable.Call call) {
        return call.arrival() >= 0 ? call.arrival() : call.departure();
    }

    private static boolean reaches(StopTimetable timetable, Boarding boarding, String station) {
        List<StopTimetable.Call> calls = boarding.trip().calls();
        // a cancelled one is listed wherever it was planned to go
        Stream<StopTimetable.Call> served = boarding.cancelled()
                ? calls.subList(boarding.index() + 1, calls.size()).stream()
                : way(boarding);
        return station(timetable, end(boarding)).equals(station)
                || served.anyMatch(call -> station(timetable, call).equals(station));
    }

    private static Map<String, Map<String, Set<String>>> ends(StopTimetable timetable, List<Boarding> boardings) {
        Map<String, Map<String, Set<String>>> ends = new HashMap<>();
        for (Boarding boarding : boardings) {
            StopTimetable.Call end = end(boarding);
            String name = name(timetable, end);
            if (!name.isEmpty()) {
                ends.computeIfAbsent(boarding.stop(), key -> new HashMap<>())
                        .computeIfAbsent(station(timetable, end), key -> new TreeSet<>(COMPLETEST))
                        .add(name);
            }
        }
        return ends;
    }

    /**
     * What {@link #reaches} lets through, by line. A call that realtime drops
     * still counts: it is back with the next trip, and a guest's choice must not
     * fall over it.
     */
    private static Map<String, Map<String, Set<String>>> reaching(StopTimetable timetable, List<Boarding> boardings,
            Map<String, Map<String, Set<String>>> ends) {
        Set<String> offered = ends.values().stream().flatMap(names -> names.keySet().stream())
                .collect(Collectors.toSet());
        Map<String, Map<String, Set<String>>> reaching = new HashMap<>();
        // the planned way is the same every day
        Set<String> seen = new HashSet<>();
        for (Boarding boarding : boardings) {
            StopTimetable.Trip trip = boarding.trip();
            if (trip.line().isEmpty()) {
                continue;
            }
            Map<String, Set<String>> lines = reaching.computeIfAbsent(boarding.stop(), key -> new HashMap<>());
            Stream.concat(Stream.of(end(boarding)),
                    seen.add(boarding.index() + "|" + trip.id()) ? plannedWay(boarding) : Stream.empty())
                    .map(call -> station(timetable, call))
                    .filter(offered::contains)
                    .forEach(station -> lines.computeIfAbsent(station, key -> new HashSet<>()).add(trip.line()));
        }
        return reaching;
    }

    /** A station where trips of several of the stops end is one destination. */
    private static List<TransitDestinationDto> destinations(Board board, List<String> stops) {
        Map<String, Set<String>> names = new TreeMap<>();
        for (String stop : stops) {
            board.ends().getOrDefault(stop, Map.of()).forEach((station, under) -> names
                    .computeIfAbsent(station, key -> new TreeSet<>(COMPLETEST))
                    .addAll(under));
        }
        // sorted once, not per station
        Set<String> lines = stopsByLine(board, stops).keySet();
        List<Map<String, Set<String>>> reaching = stops.stream()
                .map(stop -> board.reaching().getOrDefault(stop, Map.of()))
                .toList();
        return names.entrySet().stream()
                .map(entry -> new TransitDestinationDto()
                        .station(entry.getKey())
                        .names(new ArrayList<>(entry.getValue()))
                        .lines(new ArrayList<>(lines.stream()
                                .filter(line -> reaching.stream().anyMatch(
                                        from -> from.getOrDefault(entry.getKey(), Set.of()).contains(line)))
                                .toList())))
                .toList();
    }

    private static Map<String, List<String>> lines(List<Boarding> boardings) {
        Map<String, Set<String>> lines = new HashMap<>();
        for (Boarding boarding : boardings) {
            if (!boarding.trip().line().isEmpty()) {
                lines.computeIfAbsent(boarding.stop(), key -> new TreeSet<>(NATURAL)).add(boarding.trip().line());
            }
        }
        return lines.entrySet().stream()
                .collect(Collectors.toMap(Map.Entry::getKey, entry -> List.copyOf(entry.getValue())));
    }

    private static TransitDepartureDto departure(StopTimetable timetable, Boarding boarding, ZoneId zone) {
        StopTimetable.Trip trip = boarding.trip();
        List<StopTimetable.Call> calls = trip.calls();
        StopTimetable.Stop here = timetable.stops().get(calls.get(boarding.index()).stopId());
        StopTimetable.Call end = end(boarding);
        TransitDepartureDto departure = new TransitDepartureDto()
                // neighbouring stops can share trip and minute
                .id(trip.id() + "|" + boarding.scheduled() + "|" + boarding.stop())
                .stop(boarding.stop())
                .line(trip.line())
                .mode(trip.mode())
                .destination(name(timetable, end))
                .destinationStation(station(timetable, end))
                .scheduled(time(boarding.scheduled(), zone))
                .expected(time(boarding.expected(), zone))
                .realtime(boarding.run().departures().containsKey(calls.get(boarding.index()).sequence()))
                .cancelled(boarding.cancelled())
                .endsEarly(!boarding.cancelled() && end != calls.get(calls.size() - 1))
                .platform(here == null || here.platform().isEmpty() ? null : here.platform());
        way(boarding).forEach(call -> {
            Instant scheduled = boarding.dayStart().plusSeconds(arrival(call));
            departure.getStops().add(new TransitCallDto()
                    .name(name(timetable, call))
                    .station(station(timetable, call))
                    .scheduled(time(scheduled, zone))
                    .time(time(expected(scheduled, boarding.run().arrivals(), call), zone)));
        });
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

    private static Instant expected(Instant scheduled, Map<Integer, Integer> delays, StopTimetable.Call call) {
        return scheduled.plusSeconds(delays.getOrDefault(call.sequence(), 0));
    }

    private static String name(StopTimetable timetable, StopTimetable.Call call) {
        StopTimetable.Stop stop = timetable.stops().get(call.stopId());
        return stop == null ? "" : stop.name();
    }

    /** Without a station of the feed, equally named stops are one place. */
    private static String station(StopTimetable timetable, StopTimetable.Call call) {
        StopTimetable.Stop stop = timetable.stops().get(call.stopId());
        if (stop != null && !stop.parent().isEmpty()) {
            return stop.parent();
        }
        return stop == null || stop.name().isEmpty() ? call.stopId() : "name:" + stop.name();
    }

    private static OffsetDateTime time(Instant instant, ZoneId zone) {
        return instant.atZone(zone).toOffsetDateTime();
    }
}
