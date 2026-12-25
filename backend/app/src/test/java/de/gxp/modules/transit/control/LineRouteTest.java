package de.gxp.modules.transit.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;

import de.gxp.api.model.TransitStopDto;
import de.gxp.modulespi.OfferedRoute;

/**
 * Which way a line is shown on. Stops are single letters, each some kilometre from
 * the next one; the guest's stop is C.
 */
class LineRouteTest {

    private static final Instant NOW = Instant.parse("2026-12-25T10:00:00Z");
    private static final long BUILT = NOW.minus(Duration.ofDays(5)).getEpochSecond();
    private static final TransitStopDto C = GtfsFixture.stop("Haltestelle C", 49.02, 12);

    private final Map<String, StopTimetable.Stop> stops = new HashMap<>();
    private final List<StopTimetable.Trip> trips = new ArrayList<>();
    private final List<StopTimetable.Service> services = new ArrayList<>(List.of(
            new StopTimetable.Service("daily", 0b1111111, 1, LocalDate.MAX.toEpochDay(), Set.of(), Set.of())));

    private LineRouteTest trips(int perDay, String way) {
        return trips(perDay, "1", 0, way.split(" "));
    }

    private LineRouteTest trips(int perDay, String line, int service, String... way) {
        return trips(perDay, "r", line, service, way);
    }

    private LineRouteTest trips(int perDay, String route, String line, int service, String... way) {
        List<StopTimetable.Call> calls = new ArrayList<>();
        for (String id : way) {
            stops.computeIfAbsent(id, key -> new StopTimetable.Stop("Stop " + key, "",
                    49 + (key.charAt(0) - 'A') * 0.01, 12, ""));
            calls.add(new StopTimetable.Call(calls.size(), id, 36_000 + calls.size() * 60, 36_000 + calls.size() * 60,
                    true));
        }
        for (int i = 0; i < perDay; i++) {
            trips.add(new StopTimetable.Trip("t" + trips.size(), route, line, "BUS", service, calls));
        }
        return this;
    }

    private StopTimetable timetable(String... platforms) {
        Map<String, Set<String>> own = new LinkedHashMap<>();
        own.put(TimetableStore.key(C), Set.of(platforms.length == 0 ? new String[] { "C" } : platforms));
        return new StopTimetable("Europe/Berlin", BUILT, own, stops, services, trips);
    }

    private OfferedRoute route() {
        return LineRoute.of(timetable(), C, "1", NOW);
    }

    /** The list, a stop that only one direction serves with the letter of the end that goes to. */
    private static String list(OfferedRoute route) {
        return route.points().stream().map(point -> letter(point.name())
                + (point.only() == null ? "" : ">" + letter(point.only()))).collect(Collectors.joining(" "));
    }

    private static String legs(OfferedRoute route) {
        return route.legs().stream().map(leg -> letter(route.points().get(leg.from()).name())
                + letter(route.points().get(leg.to()).name())).collect(Collectors.joining(" "));
    }

    private static String ends(OfferedRoute route) {
        return route.ends().stream().map(end -> letter(route.points().get(end).name()))
                .collect(Collectors.joining(" "));
    }

    private static String letter(String name) {
        return name.substring(name.length() - 1);
    }

    @Test
    void bothDirectionsAreOnePicture() {
        OfferedRoute route = trips(5, "A B C D").trips(4, "D C B A").route();

        assertEquals("A B C D", list(route));
        assertEquals("AB BC CD", legs(route));
        assertEquals("A D", ends(route));
        assertFalse(route.varies());
        // the guest's stop as the manager stored it, whatever platform the bus uses
        assertEquals(2, route.here());
        assertEquals(new OfferedRoute.Point("Haltestelle C", 49.02, 12.0, null), route.points().get(2));
    }

    @Test
    void ofAOneWayStretchBothStreetsAreThereEachWithItsDirection() {
        OfferedRoute route = trips(5, "A X Y C D").trips(4, "D C Z A").route();

        assertEquals("A X>D Y>D Z>A C D", list(route));
        assertEquals("AX XY YC CD CZ ZA", legs(route));
        assertEquals("A D", ends(route));
        assertFalse(route.varies());
    }

    @Test
    void aLoopAtTheEndIsDrawnOnce() {
        // round to the terminus in one direction, and out of it the shorter way
        OfferedRoute route = trips(5, "A B C D E").trips(5, "E F C B A").route();
        assertEquals("A B C D>E F>A E", list(route));
        assertEquals("AB BC CD DE EF FC", legs(route));

        trips.clear();
        // ends where the loop began: that stop is in the list twice and its leg once
        route = trips(5, "A C B D E B").trips(4, "B C A").route();
        assertEquals("A C B D>B E>B B", list(route));
        assertEquals("AC CB BD DE EB", legs(route));
        assertEquals("A B", ends(route));

        trips.clear();
        route = trips(5, "A B C D E C B").route();
        assertEquals("A B C D E C B", list(route));
        assertEquals("AB BC CD DE EC", legs(route));
    }

    @Test
    void aRareLongTripDoesNotDisplaceTheUsualWay() {
        // out and back: no ring line
        OfferedRoute route = trips(20, "A B C D").trips(20, "D C B A").trips(1, "A B C D C B A").route();
        assertEquals("A B C D", list(route));
        assertEquals("A D", ends(route));
        assertFalse(route.varies());

        trips.clear();
        route = trips(20, "A B C D").trips(20, "D C B A").trips(1, "A B C D E F G H").route();
        assertEquals("A B C D", list(route));
        assertEquals("A D", ends(route));
        assertFalse(route.varies());
    }

    @Test
    void theWayGoesOnWhereEveryThirdOfItsTripsDoes() {
        // the most frequent trips are only a piece of the line
        assertEquals("A B C D E", list(trips(10, "B C D").trips(10, "D C B").trips(5, "A B C D E").trips(5, "E D C B A")
                .route()));

        trips.clear();
        assertEquals("B C D", list(trips(11, "B C D").trips(11, "D C B").trips(5, "A B C D E").trips(5, "E D C B A")
                .route()));

        trips.clear();
        // of many different ones together, as far as enough of them go
        assertEquals("B C D E", list(trips(10, "B C D").trips(3, "B C D E F").trips(3, "B C D E G").trips(3, "B C D E")
                .trips(10, "D C B").route()));
    }

    @Test
    void anEndWhereFewTripsTurnBackIsNotTakenForTheEndOfTheLine() {
        // every other trip goes out and back, and thereby past the usual end twice
        OfferedRoute route = trips(10, "B C D").trips(8, "D C B").trips(9, "D C B A X B C D").route();

        assertEquals("B C D", list(route));
        assertTrue(route.varies());
    }

    @Test
    void aLineWhoseTripsAllGoOutAndBackIsNoRing() {
        OfferedRoute route = trips(5, "A B C D C B A").route();
        assertEquals("A B C D", list(route));
        assertEquals("AB BC CD", legs(route));
        assertEquals("A D", ends(route));
        assertFalse(route.varies());

        trips.clear();
        // one street out, another back
        route = trips(5, "A B C X D Y C B A").route();
        assertEquals("A B C X>D Y>A D", list(route));
        assertEquals("A D", ends(route));
    }

    @Test
    void aTripCountsOnceForWhetherTheLineVaries() {
        // the short ones are a piece of each of the longer ones
        assertFalse(trips(40, "B C D").trips(1, "A B C D").trips(1, "B C D E").route().varies());
        trips.clear();
        assertFalse(trips(40, "B C D").trips(12, "A B C D").route().varies());
        trips.clear();
        assertTrue(trips(40, "B C D").trips(14, "A B C D").route().varies());
    }

    @Test
    void aBranchIsLeftOutAndTold() {
        OfferedRoute route = trips(9, "A B C D").trips(9, "D C B A").trips(3, "A B C X Y").trips(3, "Y X C B A")
                .route();

        assertEquals("A B C D", list(route));
        assertEquals("A D", ends(route));
        assertTrue(route.varies());
    }

    @Test
    void aStopThatABranchServesInTheOtherDirectionIsNotOneOfASingleDirection() {
        // the trips back all begin somewhere else, most of them half way
        OfferedRoute route = trips(9, "A B C D E").trips(5, "C B A").trips(3, "X E D C B A").route();

        assertEquals("A B C D E X>A", list(route));

        trips.clear();
        route = trips(9, "A B C D E").trips(5, "Y C B A").trips(2, "X E D C B A").route();
        assertEquals("A B C D E Y>A", list(route));
        assertEquals("A E Y", ends(route));
    }

    @Test
    void aLineVariesOnceEveryFourthTripGoesAnotherWay() {
        assertFalse(trips(4, "A B C D").trips(3, "D C B A").trips(2, "A B C X").route().varies());

        trips.clear();
        assertTrue(trips(3, "A B C D").trips(3, "D C B A").trips(1, "A B C X").trips(1, "Y C B A").route().varies());
    }

    @Test
    void aRingHasOneEndAndItsListEndsWhereItBegins() {
        OfferedRoute route = trips(5, "A B C D A").route();

        assertEquals("A B C>A D A", list(route));
        assertEquals("AB BC CD DA", legs(route));
        assertEquals("A", ends(route));
        assertFalse(route.varies());
    }

    @Test
    void aRingInBothDirectionsIsOnePictureWhereverItsTripsBegin() {
        OfferedRoute route = trips(5, "A B C D A").trips(4, "A D C X A").trips(3, "C D A B C").route();

        // the last ones go the first way, only from another stop
        assertEquals("A B>A X>A C D A", list(route));
        assertEquals("AB BC CD DA CX XA", legs(route));
        assertEquals("A", ends(route));
        assertFalse(route.varies());
    }

    @Test
    void aRingStaysOneWithManyTripsThatGoAPartOfIt() {
        // the most frequent single trip goes half way round, the full ones begin at different stops
        OfferedRoute route = trips(6, "B C D").trips(3, "A B C D E A").trips(3, "D E A B C D").trips(4, "C D E")
                .trips(5, "E A B C").route();

        assertEquals("A", ends(route));
        assertEquals("A B C>A D E A", list(route));
        assertFalse(route.varies());
    }

    @Test
    void ofOneDirectionOnlyTheGuestsStopSaysSo() {
        OfferedRoute route = trips(5, "A B C D").route();

        // whether the way back serves the others is not known: it does not come by here
        assertEquals("A B C>D D", list(route));
        assertEquals("A D", ends(route));
        assertFalse(route.varies());
    }

    @Test
    void aStopThatIsTheTerminusHasBothDirections() {
        OfferedRoute route = trips(5, "C D E").trips(5, "E D C").route();

        assertEquals("C D E", list(route));
        assertEquals("C E", ends(route));
        assertEquals(0, route.here());
    }

    @Test
    void ofTwoLinesOfOneNameTheMoreFrequentOneIsShown() {
        OfferedRoute route = trips(5, "A B C D").trips(4, "D C B A").trips(9, "other", "1", 0, "V", "C", "W")
                .trips(9, "other", "1", 0, "W", "C", "V").route();
        assertEquals("V C W", list(route));
        assertTrue(route.varies());

        trips.clear();
        // one direction of each: together they would be a way no bus goes
        route = trips(5, "A B C D").trips(4, "other", "1", 0, "X", "C", "B", "Y").route();
        assertEquals("A B C>D D", list(route));
        assertEquals("A D", ends(route));
    }

    @Test
    void aStopWithoutAPositionIsOnlyInTheList() {
        stops.put("B", new StopTimetable.Stop("Stop B", "", Double.NaN, Double.NaN, ""));
        stops.put("B2", new StopTimetable.Stop("Stop B", "", Double.NaN, Double.NaN, ""));
        OfferedRoute route = trips(5, "A B C D").trips(5, "D C B2 A").route();

        assertEquals("A B C D", list(route));
        assertNull(route.points().get(1).lat());
        assertEquals("AC CD", legs(route));
    }

    @Test
    void platformsOfAStationAndNamesakesCloseByAreOneStop() {
        stops.put("B1", new StopTimetable.Stop("Bahnhof Nord", "1", 49.01, 12, "station"));
        stops.put("B2", new StopTimetable.Stop("Busbahnhof", "2", 49.0101, 12, "station"));
        stops.put("D1", new StopTimetable.Stop("Markt", "", 49.03, 12, ""));
        stops.put("D2", new StopTimetable.Stop("Markt", "", 49.034, 12, ""));
        stops.put("E1", new StopTimetable.Stop("Markt", "", 49.05, 12, ""));
        stops.put("C1", new StopTimetable.Stop("Stop C", "", 49.02, 12, ""));
        stops.put("C2", new StopTimetable.Stop("Anders", "", 49.026, 12, ""));
        trips(5, "A B1 B2 C1 D1 E1").trips(4, "E1 D2 C2 B2 A");

        OfferedRoute route = LineRoute.of(timetable("C1", "C2"), C, "1", NOW);

        assertEquals(List.of("Stop A", "Bahnhof Nord", "Haltestelle C", "Markt", "Markt"),
                route.points().stream().map(OfferedRoute.Point::name).toList());
        assertTrue(route.points().stream().allMatch(point -> point.only() == null));
    }

    @Test
    void onlyTripsOfTheComingDaysCount() {
        LocalDate today = LocalDate.of(2026, 12, 25);
        services.add(new StopTimetable.Service("over", 0b1111111, 1, today.toEpochDay() - 3, Set.of(), Set.of()));
        services.add(new StopTimetable.Service("in two weeks", 0b1111111, today.toEpochDay() + 14,
                today.toEpochDay() + 90, Set.of(), Set.of()));
        trips(9, "1", 1, "A", "X", "C").trips(9, "1", 2, "A", "Y", "C").trips(1, "A B C");

        assertEquals("A B C", list(route()));
        assertFalse(route().varies());

        services.set(0, new StopTimetable.Service("daily", 0, 1, 0, Set.of(), Set.of()));
        assertNull(route());
    }

    @Test
    void theNightTripThatStillComesByHasARoute() {
        // yesterday's last one, two hours after midnight at the stop
        LocalDate yesterday = LocalDate.of(2026, 12, 24);
        services.add(new StopTimetable.Service("once", 0, 1, 0, Set.of(yesterday.toEpochDay()), Set.of()));
        trips(1, "1", 1, "A", "C", "D");
        List<StopTimetable.Call> late = Stream.of("A", "C", "D").map(id -> new StopTimetable.Call(0, id, 93_600, 93_600,
                true)).toList();
        trips.set(0, new StopTimetable.Trip("late", "r", "1", "BUS", 1, late));

        assertNotNull(LineRoute.of(timetable(), C, "1", Instant.parse("2026-12-25T00:30:00Z")));
        assertNull(LineRoute.of(timetable(), C, "1", Instant.parse("2026-12-25T02:30:00Z")));
    }

    @Test
    void nothingIsShownForAnUnknownLineOrStopOrWithAnOldTimetable() {
        trips(5, "A B C D").trips(5, "2", 0, "A", "B", "D");

        assertNotNull(route());
        assertNull(LineRoute.of(timetable(), C, "2", NOW)); // does not call here
        assertNull(LineRoute.of(timetable(), C, "", NOW));
        assertNull(LineRoute.of(timetable(), GtfsFixture.stop("Stop B", 49.01, 12), "1", NOW));
        assertNull(LineRoute.of(timetable(), C, "1", NOW.plus(Duration.ofDays(26))));
    }
}
