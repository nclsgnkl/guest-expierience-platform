package de.gxp.modules.transit.control;

import static de.gxp.modules.transit.control.RealtimeFixture.late;
import static de.gxp.modules.transit.control.RealtimeFixture.skipped;
import static de.gxp.modules.transit.control.RealtimeFixture.stop;
import static de.gxp.modules.transit.control.RealtimeFixture.trip;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.nio.file.Path;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;

import com.google.transit.realtime.GtfsRealtime.TripDescriptor;
import com.google.transit.realtime.GtfsRealtime.TripUpdate;
import com.google.transit.realtime.GtfsRealtime.TripUpdate.StopTimeEvent;
import com.google.transit.realtime.GtfsRealtime.TripUpdate.StopTimeUpdate;

import de.gxp.api.model.TransitCallDto;
import de.gxp.api.model.TransitDepartureDto;
import de.gxp.api.model.TransitStopDto;

/**
 * One trip "t", daily: {@code start} 07:50, the guests' stop {@code p1} 08:00,
 * {@code mid} 08:05, {@code end} 08:10, at sequences 1 to 4.
 */
class RealtimeRunsTest {

    /** Wednesday, 07:00 in Berlin. */
    private static final Instant NOW = Instant.parse("2026-12-23T06:00:00Z");
    private static final String TODAY = "20261223";

    @TempDir
    Path directory;

    private StopTimetable timetable;

    @BeforeEach
    void read() throws IOException {
        timetable = read(GtfsFixture.stops());
    }

    private StopTimetable read(List<TransitStopDto> stored) throws IOException {
        GtfsFixture feed = GtfsFixture.feed()
                .rows("stops.txt", "start,Startplatz,49.03,12.0,0,,")
                .table("trips.txt", "route_id,service_id,trip_id", "r1,daily,t")
                .table("stop_times.txt", "trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type",
                        "t,07:50:00,07:50:00,start,1,0",
                        "t,08:00:00,08:00:00,p1,2,0",
                        "t,08:05:00,08:05:00,mid,3,0",
                        "t,08:10:00,08:10:00,end,4,0");
        return TimetableImport.read(feed.zip(directory), stored, NOW, GtfsZip.Limits.DEFAULT).orElseThrow();
    }

    private static String id(String tripAndTime) {
        return tripAndTime + "|" + TimetableStore.key(GtfsFixture.stops().getFirst());
    }

    private TransitDepartureDto today(TripUpdate.Builder update) {
        var runs = RealtimeRuns.of(timetable,
                Map.of(new Departures.RunId("t", LocalDate.of(2026, 12, 23)), update.build()));
        return Departures.at(timetable, runs, NOW).getDepartures().get(0);
    }

    /** Scheduled 08:00 in Berlin, 07:00 UTC. */
    private static int minutesLate(TransitDepartureDto departure) {
        return (int) java.time.Duration.between(departure.getScheduled(), departure.getExpected()).toMinutes();
    }

    private static List<String> way(TransitDepartureDto departure) {
        return departure.getStops().stream()
                .map(call -> call.getName() + " " + call.getTime().toLocalTime())
                .toList();
    }

    @Test
    void theLastUpdateBeforeTheStopHoldsThereAndOnwardsUpToTheNext() {
        TransitDepartureDto departure = today(trip("t", TODAY, late(1, "start", 120), late(4, "end", 300)));

        assertTrue(departure.getRealtime());
        assertEquals(2, minutesLate(departure));
        assertEquals(List.of("Müllerstraße 08:07", "Musterdorf Bahnhof 08:15"), way(departure));
    }

    @Test
    void atTheStopTheDepartureCountsAndFurtherOnTheArrival() {
        StopTimeUpdate.Builder here = stop(2, "p1")
                .setArrival(StopTimeEvent.newBuilder().setDelay(60))
                .setDeparture(StopTimeEvent.newBuilder().setDelay(180));
        StopTimeUpdate.Builder there = stop(3, "mid")
                .setArrival(StopTimeEvent.newBuilder().setDelay(240))
                .setDeparture(StopTimeEvent.newBuilder().setDelay(360));

        TransitDepartureDto departure = today(trip("t", TODAY, here, there));

        assertEquals(3, minutesLate(departure));
        // from mid onwards: how late it left mid
        assertEquals(List.of("Müllerstraße 08:09", "Musterdorf Bahnhof 08:16"), way(departure));
    }

    @Test
    void atAStoredStopFurtherOnTheArrivalCountsForTheWayThereAndTheDepartureForBoarding() throws IOException {
        timetable = read(List.of(GtfsFixture.stops().getFirst(), GtfsFixture.stop("Müllerstraße", 49.01, 12.0)));
        StopTimeUpdate.Builder there = stop(3, "mid")
                .setArrival(StopTimeEvent.newBuilder().setDelay(360))
                .setDeparture(StopTimeEvent.newBuilder().setDelay(60));
        var runs = RealtimeRuns.of(timetable,
                Map.of(new Departures.RunId("t", LocalDate.of(2026, 12, 23)), trip("t", TODAY, there).build()));

        List<TransitDepartureDto> departures = Departures.at(timetable, runs, NOW).getDepartures();

        assertEquals(List.of("Müllerstraße 08:11", "Musterdorf Bahnhof 08:11"), way(departures.get(0)));
        assertEquals("08:06", departures.get(1).getExpected().toLocalTime().toString());
    }

    @Test
    void onScheduleBeforeTheTripStartsIsReportedAsSuch() {
        TransitDepartureDto departure = today(trip("t", TODAY, late(1, "start", 0)));

        assertTrue(departure.getRealtime());
        assertEquals(0, minutesLate(departure));
    }

    @Test
    void saysNothingAboutAStopBeforeTheFirstUpdate() {
        TransitDepartureDto departure = today(trip("t", TODAY, late(3, "mid", 600)));

        assertFalse(departure.getRealtime());
        assertEquals(0, minutesLate(departure));
        assertEquals(List.of("Müllerstraße 08:15", "Musterdorf Bahnhof 08:20"), way(departure));
    }

    @ParameterizedTest
    @MethodSource("delays")
    void anEarlinessIsTakenAsReportedAndADelayUpToTwelveHours(int seconds, boolean taken) {
        TransitDepartureDto departure = today(trip("t", TODAY, late(1, "start", seconds)));

        assertEquals(taken, departure.getRealtime());
        assertEquals(taken ? departure.getScheduled().plusSeconds(seconds) : departure.getScheduled(),
                departure.getExpected());
    }

    static Stream<Arguments> delays() {
        return Stream.of(Arguments.of(-1119, true), Arguments.of(43_200, true), Arguments.of(43_201, false));
    }

    @Test
    void aBusReportedFarTooEarlyBeforeItsStartIsShownAsEarly() {
        TransitDepartureDto departure = today(trip("t", TODAY, late(1, "start", -1119)));

        assertTrue(departure.getRealtime());
        assertEquals("07:41:21", departure.getExpected().toLocalTime().toString());
        assertEquals(List.of("Müllerstraße 07:46:21", "Musterdorf Bahnhof 07:51:21"), way(departure));
    }

    @ParameterizedTest
    @ValueSource(ints = {Integer.MIN_VALUE, -86_400})
    void anExtremeEarlinessKeepsTheRunUntilItsPlannedTime(int seconds) {
        var runs = RealtimeRuns.of(timetable, Map.of(new Departures.RunId("t", LocalDate.of(2026, 12, 23)),
                trip("t", TODAY, late(1, "start", seconds)).build()));

        List<TransitDepartureDto> before = Departures.at(timetable, runs, NOW).getDepartures();
        List<TransitDepartureDto> after = Departures.at(timetable, runs, Instant.parse("2026-12-23T07:00:31Z"))
                .getDepartures();

        assertEquals(id("t|2026-12-23T07:00:00Z"), before.get(0).getId());
        assertEquals(id("t|2026-12-24T07:00:00Z"), before.get(1).getId());
        assertEquals(id("t|2026-12-24T07:00:00Z"), after.get(0).getId());
    }

    @Test
    void theListFollowsTheExpectedTimeHoweverEarly() {
        // tomorrow's run reported 23 and a half hours early: due today at 08:30, after today's
        var runs = RealtimeRuns.of(timetable, Map.of(new Departures.RunId("t", LocalDate.of(2026, 12, 24)),
                trip("t", "20261224", late(1, "start", -84_600)).build()));
        Instant now = Instant.parse("2026-12-23T07:10:00Z");

        List<TransitDepartureDto> departures = Departures.at(timetable, runs, now).getDepartures();

        assertEquals(id("t|2026-12-24T07:00:00Z"), departures.get(0).getId());
        assertEquals("2026-12-23T08:30+01:00", departures.get(0).getExpected().toString());
        assertEquals(id("t|2026-12-25T07:00:00Z"), departures.get(1).getId());
    }

    @Test
    void anEarlyBusStaysUntilItsPlannedTime() {
        // left the start four minutes early: due at the guests' stop 07:56 instead of 08:00
        var runs = RealtimeRuns.of(timetable, Map.of(new Departures.RunId("t", LocalDate.of(2026, 12, 23)),
                trip("t", TODAY, late(1, "start", -240)).build()));

        TransitDepartureDto before = Departures.at(timetable, runs, Instant.parse("2026-12-23T07:00:30Z"))
                .getDepartures().get(0);
        TransitDepartureDto after = Departures.at(timetable, runs, Instant.parse("2026-12-23T07:00:31Z"))
                .getDepartures().get(0);

        assertEquals(id("t|2026-12-23T07:00:00Z"), before.getId());
        assertEquals(-4, minutesLate(before));
        assertEquals(List.of("Müllerstraße 08:01", "Musterdorf Bahnhof 08:06"), way(before));
        assertEquals(List.of("08:05", "08:10"),
                before.getStops().stream().map(call -> call.getScheduled().toLocalTime().toString()).toList());
        assertEquals(id("t|2026-12-24T07:00:00Z"), after.getId());
    }

    @Test
    void aLateBusStaysUntilItsExpectedTime() {
        var runs = RealtimeRuns.of(timetable, Map.of(new Departures.RunId("t", LocalDate.of(2026, 12, 23)),
                trip("t", TODAY, late(1, "start", 240)).build()));

        List<TransitDepartureDto> departures = Departures
                .at(timetable, runs, Instant.parse("2026-12-23T07:04:30Z")).getDepartures();

        assertEquals(id("t|2026-12-23T07:00:00Z"), departures.get(0).getId());
    }

    @Test
    void noDataEndsWhatAnEarlierStopSaid() {
        TransitDepartureDto departure = today(trip("t", TODAY, late(1, "start", 120),
                stop(2, "p1").setScheduleRelationship(StopTimeUpdate.ScheduleRelationship.NO_DATA)));

        assertFalse(departure.getRealtime());
        assertEquals(List.of("Müllerstraße 08:05", "Musterdorf Bahnhof 08:10"), way(departure));
    }

    @Test
    void anUpdateOfAnotherServiceDayChangesNothingToday() {
        var runs = RealtimeRuns.of(timetable, Map.of(new Departures.RunId("t", LocalDate.of(2026, 12, 24)),
                trip("t", "20261224", late(2, "p1", 300)).build()));

        List<TransitDepartureDto> departures = Departures.at(timetable, runs, NOW).getDepartures();

        assertFalse(departures.get(0).getRealtime());
        assertEquals(5, minutesLate(departures.get(1)));
    }

    @Test
    void aCancelledTripSaysSo() {
        TripUpdate.Builder update = trip("t", TODAY);
        update.getTripBuilder().setScheduleRelationship(TripDescriptor.ScheduleRelationship.CANCELED);

        TransitDepartureDto departure = today(update);

        assertTrue(departure.getCancelled());
        assertEquals(List.of("Müllerstraße", "Musterdorf Bahnhof"),
                departure.getStops().stream().map(TransitCallDto::getName).toList());
    }

    @Test
    void allStopsSkippedIsACancellationAlsoWhenOnlySomeAreListed() {
        assertTrue(today(trip("t", TODAY, skipped(1, "start"), skipped(2, "p1"), skipped(3, "mid"),
                skipped(4, "end"))).getCancelled());
        // without the guests' stop among them
        assertTrue(today(trip("t", TODAY, skipped(1, "start"), skipped(4, "end"))).getCancelled());
    }

    @Test
    void theGuestsStopSkippedIsACancellationThere() {
        TransitDepartureDto departure = today(trip("t", TODAY, late(1, "start", 240), skipped(2, "p1")));

        assertTrue(departure.getCancelled());
        assertEquals(departure.getScheduled(), departure.getExpected());
    }

    @Test
    void aPartOfTheWayThatDropsOutLeavesTheTripRunningWithoutThoseStops() {
        TransitDepartureDto departure = today(trip("t", TODAY, skipped(3, "mid")));

        assertFalse(departure.getCancelled());
        assertFalse(departure.getRealtime());
        assertEquals(List.of("Musterdorf Bahnhof 08:10"), way(departure));
    }

    @Test
    void aSkippedStopDoesNotEndTheDelay() {
        TransitDepartureDto departure = today(trip("t", TODAY, late(1, "start", 120), skipped(2, "p1"),
                late(4, "end", 0)));

        assertEquals(List.of("Müllerstraße 08:07", "Musterdorf Bahnhof 08:10"), way(departure));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("otherBuilds")
    void anUpdateThatDoesNotFitTheTimetableIsDropped(String name, TripUpdate.Builder update) {
        TransitDepartureDto departure = today(update);

        assertFalse(departure.getRealtime());
        assertFalse(departure.getCancelled());
        assertEquals(List.of("Müllerstraße 08:05", "Musterdorf Bahnhof 08:10"), way(departure));
    }

    static Stream<Arguments> otherBuilds() {
        TripUpdate.Builder route = trip("t", TODAY, late(2, "p1", 300));
        route.getTripBuilder().setRouteId("r9");
        TripUpdate.Builder cancelled = trip("t", TODAY, skipped(2, "elsewhere"));
        cancelled.getTripBuilder().setScheduleRelationship(TripDescriptor.ScheduleRelationship.CANCELED);
        return Stream.of(
                Arguments.of("another route", route),
                Arguments.of("another stop at a sequence", trip("t", TODAY, late(2, "p1", 300), late(3, "end", 0))),
                Arguments.of("a sequence the trip has not", trip("t", TODAY, late(2, "p1", 300), late(9, "end", 0))),
                Arguments.of("cancellation of another trip", cancelled));
    }
}
