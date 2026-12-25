package de.gxp.modules.transit.control;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import de.gxp.api.model.TransitStopDto;
import de.gxp.modulespi.OfferedRoute;
import de.gxp.modulespi.OfferedRoute.Leg;
import de.gxp.modulespi.OfferedRoute.Point;

/**
 * Where a line goes that calls at a stop, both directions in one picture. The feed
 * does not say which trips belong together, so the ways themselves tell: the most
 * frequent one is one direction, the other is the most frequent that goes against it.
 */
final class LineRoute {

    /**
     * From this share of its trips on that go another way, a line is said to vary. Most
     * lines have a few such trips: said of nearly all of them, it would tell nothing.
     */
    private static final double VARYING = 0.25;

    /** A stop on the way: all platforms that count as one, and one of them for name and position. */
    private record Place(String id, StopTimetable.Stop stop) {
    }

    private record Run(String route, List<String> stopIds) {
    }

    /**
     * @param route the feed's id of the line: two lines can have one name
     * @param runs  how often trips go this way in the coming days
     */
    private record Way(String route, List<Place> places, int runs) {

        List<String> ids() {
            return places.stream().map(Place::id).toList();
        }

        boolean ring() {
            return places.size() > 2 && places.getFirst().id().equals(places.getLast().id());
        }

        /** The ids; for a ring twice around, so that one that begins elsewhere is found in it. */
        List<String> around() {
            List<String> ids = ids();
            return !ring() ? ids : Stream.concat(ids.stream(), ids.stream().skip(1)).toList();
        }

        Way withRuns(int runs) {
            return new Way(route, places, runs);
        }
    }

    private LineRoute() {
    }

    /** {@code null} when no trip of the line calls at the stop in the coming days. */
    static OfferedRoute of(StopTimetable timetable, TransitStopDto stop, String line, Instant now) {
        Set<String> here = timetable.platforms().getOrDefault(TimetableStore.key(stop), Set.of());
        if (here.isEmpty() || line.isEmpty() || !Departures.holds(timetable, now)) {
            return null;
        }
        Map<Run, Integer> runs = runs(timetable, here, line, now);
        Map<String, StopTimetable.Stop> stops = runs.keySet().stream().flatMap(run -> run.stopIds().stream()).distinct()
                .sorted()
                .filter(id -> timetable.stops().containsKey(id) && !timetable.stops().get(id).name().isBlank())
                .collect(Collectors.toMap(Function.identity(), timetable.stops()::get, (one, same) -> one,
                        LinkedHashMap::new));
        Map<String, String> places = places(stops, here);
        // the longer ones come first, and of equals the first one is taken
        List<Way> ways = longest(ways(runs, stops, places));
        Comparator<Way> frequent = Comparator.comparingInt(Way::runs);
        Way there = ways.stream().max(frequent).orElse(null);
        if (there == null) {
            return null;
        }
        List<Way> others = ways.stream().filter(way -> way != there && way.route().equals(there.route())).toList();
        Way back = others.stream().filter(way -> against(there, way)).max(frequent).orElse(null);
        String place = here.stream().map(places::get).filter(Objects::nonNull).findAny().orElse(null);
        int all = ways.stream().mapToInt(Way::runs).sum();
        int shown = there.runs() + (back == null ? 0 : back.runs());
        return picture(there, back, others, place, stop, all - shown >= all * VARYING);
    }

    /**
     * How often each sequence of calls is run in the days the lines are known for,
     * so that each of these lines has a route. Those that have passed today count
     * too: the picture must not change in the course of a day.
     */
    private static Map<Run, Integer> runs(StopTimetable timetable, Set<String> here, String line, Instant now) {
        ZoneId zone = ZoneId.of(timetable.timeZone());
        LocalDate today = LocalDate.ofInstant(now, zone);
        List<StopTimetable.Trip> trips = timetable.trips().stream().filter(trip -> trip.line().equals(line))
                .filter(trip -> trip.calls().stream().anyMatch(call -> here.contains(call.stopId()))).toList();
        Map<Run, Integer> runs = new LinkedHashMap<>();
        for (int offset = -Departures.DAYS_BACK; offset <= Departures.DAYS_AHEAD; offset++) {
            LocalDate day = today.plusDays(offset);
            Instant dayStart = Departures.dayStart(day, zone);
            boolean[] running = Departures.running(timetable, day);
            for (StopTimetable.Trip trip : trips) {
                if (running[trip.service()] && (offset >= 0 || trip.calls().stream()
                        .anyMatch(call -> here.contains(call.stopId())
                                && !dayStart.plusSeconds(Departures.arrival(call)).isBefore(now)))) {
                    runs.merge(new Run(trip.routeId(), trip.calls().stream().map(StopTimetable.Call::stopId).toList()),
                            1, Integer::sum);
                }
            }
        }
        return runs;
    }

    /** The sequences of calls as ways: platforms of one stop count as one. */
    private static List<Way> ways(Map<Run, Integer> runs, Map<String, StopTimetable.Stop> stops,
            Map<String, String> places) {
        // the most frequent first: its platforms stand for the way
        Map<Run, Way> ways = new LinkedHashMap<>();
        runs.entrySet().stream().sorted(Map.Entry.<Run, Integer>comparingByValue().reversed())
                .forEach(run -> {
                    List<Place> way = new ArrayList<>();
                    for (String id : run.getKey().stopIds()) {
                        String place = places.get(id);
                        // two platforms in a row are one stop
                        if (place != null && (way.isEmpty() || !way.getLast().id().equals(place))) {
                            way.add(new Place(place, stops.get(id)));
                        }
                    }
                    if (way.size() > 1) {
                        String route = run.getKey().route();
                        ways.merge(new Run(route, way.stream().map(Place::id).toList()),
                                new Way(route, way, run.getValue()),
                                (known, same) -> known.withRuns(known.runs() + same.runs()));
                    }
                });
        return List.copyOf(ways.values());
    }

    /** By the id of a platform one that stands for its stop: the same station, or the same name close by. */
    private static Map<String, String> places(Map<String, StopTimetable.Stop> stops, Set<String> here) {
        Map<String, String> joined = new HashMap<>();
        Map<String, List<String>> named = new HashMap<>();
        stops.forEach((id, stop) -> {
            if (!stop.parent().isEmpty()) {
                join(joined, id, stop.parent());
            }
            if (here.contains(id)) {
                join(joined, id, here.iterator().next());
            }
            List<String> namesakes = named.computeIfAbsent(GtfsStops.normalise(stop.name()),
                    name -> new ArrayList<>());
            namesakes.stream().filter(other -> GtfsStops.same(stop, stops.get(other)))
                    .forEach(other -> join(joined, id, other));
            namesakes.add(id);
        });
        return stops.keySet().stream().collect(Collectors.toMap(Function.identity(), id -> head(joined, id)));
    }

    private static void join(Map<String, String> joined, String id, String other) {
        String head = head(joined, id);
        String otherHead = head(joined, other);
        if (!head.equals(otherHead)) {
            joined.put(head, otherHead);
        }
    }

    private static String head(Map<String, String> joined, String id) {
        String head = id;
        while (joined.containsKey(head)) {
            head = joined.get(head);
        }
        return head;
    }

    /**
     * Those that do not lie within a longer one, with the runs of the ways that do:
     * a trip that begins or ends on the way of others is no way of its own.
     */
    private static List<Way> longest(List<Way> ways) {
        List<Way> longest = new ArrayList<>();
        ways.stream().sorted(Comparator.comparingInt((Way way) -> way.places().size()).thenComparingInt(Way::runs)
                .reversed()).filter(way -> longest.stream().noneMatch(longer -> within(way, longer)))
                .forEach(longest::add);
        return longest.stream().map(longer -> longer.withRuns(ways.stream().filter(way -> within(way, longer))
                .mapToInt(Way::runs).sum())).toList();
    }

    private static boolean within(Way way, Way longer) {
        return way.route().equals(longer.route()) && Collections.indexOfSubList(longer.around(), way.ids()) >= 0;
    }

    /** Whether the way goes through the stops of both mostly in the opposite order. */
    private static boolean against(Way there, Way way) {
        List<String> order = there.around();
        List<String> common = way.ids().stream().filter(order::contains).toList();
        int back = 0;
        for (int i = 1; i < common.size(); i++) {
            back -= Integer.signum(step(order, common.get(i - 1), common.get(i)));
        }
        return back > 0;
    }

    /** The shortest way from one to the other in the sequence, which may hold both several times; 0 to itself. */
    private static int step(List<String> order, String from, String to) {
        if (from.equals(to)) {
            return 0;
        }
        int shortest = 0;
        for (int i = 0; i < order.size(); i++) {
            for (int j = 0; j < order.size(); j++) {
                if (order.get(i).equals(from) && order.get(j).equals(to)
                        && (shortest == 0 || Math.abs(j - i) < Math.abs(shortest))) {
                    shortest = j - i;
                }
            }
        }
        return shortest;
    }

    /**
     * @param back   {@code null} when the line is known in one direction only
     * @param others the ways of the line that may not be in the picture
     * @param place  the id of the stop's own place, shown as the manager stored it
     */
    private static OfferedRoute picture(Way there, Way back, List<Way> others, String place, TransitStopDto stop,
            boolean varies) {
        List<Way> directions = back == null ? List.of(there) : List.of(there, back);
        List<Place> list = back == null ? there.places() : woven(there.places(), back.places().reversed());
        Map<String, Integer> first = new HashMap<>();
        for (int i = 0; i < list.size(); i++) {
            first.putIfAbsent(list.get(i).id(), i);
        }
        Map<String, StopTimetable.Stop> stops = new HashMap<>();
        directions.stream().flatMap(way -> way.places().stream()).forEach(known -> stops.merge(known.id(),
                known.stop(), (one, other) -> Double.isNaN(one.lat()) ? other : one));
        stops.put(place, new StopTimetable.Stop(stop.getName(), "", stop.getLat(), stop.getLon(), ""));

        // a stop that a way not shown serves in the other direction is not one of only one direction
        Set<String> served = new HashSet<>(there.ids());
        Set<String> servedBack = new HashSet<>();
        others.forEach(way -> (against(there, way) ? servedBack : served).addAll(way.ids()));
        String last = there.places().getLast().id();
        String lastBack = back == null ? null : back.places().getLast().id();
        boolean once = there.ids().stream().skip(there.ring() ? 1 : 0).filter(place::equals).count() == 1;
        List<Point> points = list.stream().map(Place::id).map(id -> {
            String end = null;
            if (back != null) {
                end = !servedBack.contains(id) ? last : !served.contains(id) ? lastBack : null;
            } else if (id.equals(place) && once) {
                // of the others nothing is known: the way back may lead past this one alone
                end = last;
            }
            String only = end == null || end.equals(id) && !there.ring() ? null : stops.get(end).name();
            StopTimetable.Stop shown = stops.get(id);
            boolean located = !Double.isNaN(shown.lat());
            return new Point(shown.name(), located ? shown.lat() : null, located ? shown.lon() : null, only);
        }).toList();

        Set<Leg> legs = new LinkedHashSet<>();
        for (Way way : directions) {
            List<Integer> drawn = way.ids().stream().map(first::get).filter(i -> points.get(i).lat() != null).toList();
            for (int i = 1; i < drawn.size(); i++) {
                Leg leg = new Leg(drawn.get(i - 1), drawn.get(i));
                if (leg.from() != leg.to() && !legs.contains(new Leg(leg.to(), leg.from()))) {
                    legs.add(leg);
                }
            }
        }
        List<Integer> ends = directions.stream().flatMap(way -> Stream.of(way.places().getFirst(),
                way.places().getLast())).map(end -> first.get(end.id())).distinct().toList();
        return new OfferedRoute(points, first.get(place), List.copyOf(legs), ends, varies);
    }

    /**
     * The first way with the stops of the other put in between those both have: first
     * those only the one serves, then those only the other does.
     */
    private static List<Place> woven(List<Place> way, List<Place> other) {
        int[][] common = new int[way.size() + 1][other.size() + 1];
        for (int row = way.size() - 1; row >= 0; row--) {
            for (int column = other.size() - 1; column >= 0; column--) {
                common[row][column] = way.get(row).id().equals(other.get(column).id())
                        ? common[row + 1][column + 1] + 1
                        : Math.max(common[row + 1][column], common[row][column + 1]);
            }
        }
        // a stop both have in another order is in the list once, where the first way has it
        Set<String> listed = way.stream().map(Place::id).collect(Collectors.toCollection(HashSet::new));
        List<Place> woven = new ArrayList<>();
        List<Place> between = new ArrayList<>();
        int i = 0;
        int j = 0;
        while (i < way.size() || j < other.size()) {
            if (i < way.size() && j < other.size() && way.get(i).id().equals(other.get(j).id())) {
                woven.addAll(between);
                between.clear();
                woven.add(way.get(i++));
                j++;
            } else if (j == other.size() || i < way.size() && common[i + 1][j] >= common[i][j + 1]) {
                woven.add(way.get(i++));
            } else {
                if (listed.add(other.get(j).id())) {
                    between.add(other.get(j));
                }
                j++;
            }
        }
        woven.addAll(between);
        return woven;
    }
}
