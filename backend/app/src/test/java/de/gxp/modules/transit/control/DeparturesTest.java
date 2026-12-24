package de.gxp.modules.transit.control;

import static de.gxp.modules.transit.control.GtfsFixture.LAT;
import static de.gxp.modules.transit.control.GtfsFixture.LON;
import static de.gxp.modules.transit.control.GtfsFixture.STOP;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import de.gxp.api.model.TransitCallDto;
import de.gxp.api.model.TransitDepartureDto;
import de.gxp.api.model.TransitDestinationDto;
import de.gxp.api.model.TransitLiveDto;
import de.gxp.api.model.TransitStopDto;
import de.gxp.api.model.TransitStopLinesDto;
import de.gxp.api.model.TransitWidgetDto;
import jakarta.ws.rs.WebApplicationException;

/** Line 1 leaves platform 1 at 08:00 every day; see {@link GtfsFixture}. */
class DeparturesTest {

    /** Wednesday, 07:00 in Berlin. */
    private static final Instant NOW = Instant.parse("2026-12-23T06:00:00Z");

    private static final TransitStopDto MARKT = GtfsFixture.stop(STOP, LAT, LON);
    private static final TransitStopDto MID = GtfsFixture.stop("Müllerstraße", 49.01, LON);
    private static final TransitStopDto APART = GtfsFixture.stop("Anderswo", 49.5, 12.5);
    private static final TransitStopDto UNKNOWN = GtfsFixture.stop("Verschwunden", LAT, LON);

    @TempDir
    Path directory;

    private StopTimetable timetable(GtfsFixture feed, Instant built) throws IOException {
        return TimetableImport.read(feed.zip(directory), GtfsFixture.stops(), built, GtfsZip.Limits.DEFAULT)
                .orElseThrow();
    }

    private List<TransitDepartureDto> departures(GtfsFixture feed, Instant now) throws IOException {
        return Departures.at(timetable(feed, now.minus(Duration.ofDays(1))), Map.of(), now).getDepartures();
    }

    private static List<Instant> times(List<TransitDepartureDto> departures) {
        return departures.stream().map(departure -> departure.getScheduled().toInstant()).toList();
    }

    /** The fixture with these rows instead of line 1's times; all trips run daily. */
    private static GtfsFixture trips(String... stopTimes) {
        GtfsFixture feed = GtfsFixture.feed()
                .table("stop_times.txt", "trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type")
                .rows("stop_times.txt", stopTimes);
        feed.table("trips.txt", "route_id,service_id,trip_id");
        List<String> ids = new ArrayList<>();
        for (String row : stopTimes) {
            String id = row.substring(0, row.indexOf(','));
            if (!ids.contains(id)) {
                ids.add(id);
                feed.rows("trips.txt", "r1,daily," + id);
            }
        }
        return feed;
    }

    @Test
    void showsLineDestinationPlatformAndTheFurtherWayInLocalTime() throws IOException {
        TransitLiveDto live = Departures.at(timetable(GtfsFixture.feed(), NOW), Map.of(), NOW);

        assertEquals("Europe/Berlin", live.getTimeZone());
        assertEquals(NOW, live.getAsOf().toInstant());
        TransitDepartureDto first = live.getDepartures().get(0);
        assertEquals(id("t1|2026-12-23T07:00:00Z", MARKT), first.getId());
        assertEquals(TimetableStore.key(MARKT), first.getStop());
        assertEquals("1", first.getLine());
        assertEquals("BUS", first.getMode());
        assertEquals("Musterdorf Bahnhof", first.getDestination());
        assertEquals("1", first.getPlatform());
        assertEquals("2026-12-23T08:00+01:00", first.getScheduled().toString());
        assertEquals(first.getScheduled(), first.getExpected());
        assertEquals(List.of("Müllerstraße", "Musterdorf Bahnhof"),
                first.getStops().stream().map(TransitCallDto::getName).toList());
        assertEquals(Instant.parse("2026-12-23T07:05:00Z"), first.getStops().get(0).getTime().toInstant());
    }

    @Test
    void theWidgetShowsTheNextThreeOfItsStopWithTheirTimeByTheTimetable() throws IOException {
        StopTimetable timetable = TimetableImport.read(trips(
                "a,07:00:20,07:00:20,p1,1,0", "a,07:10:00,07:10:00,end,2,0",
                "b,08:00:00,08:00:00,p1,1,0", "b,08:10:00,08:10:00,mid,2,0",
                "c,09:00:00,09:00:00,other,1,0", "c,09:10:00,09:10:00,far,2,0",
                "d,10:00:00,10:00:00,p1,1,0", "d,10:10:00,10:10:00,end,2,0",
                "e,11:00:00,11:00:00,p1,1,0", "e,11:10:00,11:10:00,end,2,0").zip(directory),
                List.of(MARKT, APART), NOW, GtfsZip.Limits.DEFAULT).orElseThrow();
        Departures.Board board = Departures.board(timetable, Map.of(), NOW);

        TransitWidgetDto widget = Departures.widget(board, MARKT, Set.of(), NOW);

        assertEquals(STOP, widget.getStop());
        assertEquals("Europe/Berlin", widget.getTimeZone());
        assertEquals(NOW, widget.getServerTime().toInstant());
        assertEquals(List.of("1 Musterdorf Bahnhof 2026-12-23T07:00:20+01:00",
                "1 Müllerstraße 2026-12-23T08:00+01:00", "1 Musterdorf Bahnhof 2026-12-23T10:00+01:00"),
                widget.getDepartures().stream().map(departure -> departure.getLine() + " "
                        + departure.getDestination() + " " + departure.getScheduled()).toList());
        // the same board some seconds later: one has left
        assertEquals("2026-12-23T08:00+01:00", Departures.widget(board, MARKT, Set.of(), NOW.plusSeconds(51))
                .getDepartures().getFirst().getScheduled().toString());
        assertEquals("2026-12-23T09:00+01:00",
                Departures.widget(board, APART, Set.of(), NOW).getDepartures().getFirst().getScheduled().toString());
    }

    @Test
    void theWidgetTellsNoDataFromNoDepartures() throws IOException {
        StopTimetable ended = timetable(GtfsFixture.feed().table("calendar.txt",
                "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date",
                "daily,1,1,1,1,1,1,1,20260101,20260201"), NOW);

        assertEquals(List.of(),
                Departures.widget(Departures.board(ended, Map.of(), NOW), MARKT, Set.of(), NOW).getDepartures());
        assertNull(Departures.widget(Departures.board(ended, Map.of(), NOW), UNKNOWN, Set.of(), NOW).getDepartures());
        assertNull(Departures.widget(Departures.board(null, Map.of(), NOW), MARKT, Set.of(), NOW).getDepartures());
        // older than 30 days
        Instant late = NOW.plus(Duration.ofDays(31));
        assertNull(Departures.widget(Departures.board(ended, Map.of(), late), MARKT, Set.of(), late).getDepartures());
    }

    @Test
    void stopsOfOneStationShareItsKeyWhateverTheirNames() throws IOException {
        GtfsFixture feed = trips(
                "long,08:00:00,08:00:00,p1,1,0", "long,08:10:00,08:10:00,a,2,0",
                "short,09:00:00,09:00:00,p1,1,0", "short,09:05:00,09:05:00,mid,2,0", "short,09:10:00,09:10:00,b,3,0")
                .rows("stops.txt",
                        "hbf,Hauptbahnhof,49.03,12.0,1,,",
                        "a,Musterstadt Hauptbahnhof,49.03,12.0,0,hbf,A",
                        "b,Hauptbahnhof,49.03,12.0,0,hbf,B");

        List<TransitDepartureDto> departures = departures(feed, NOW);

        assertEquals("Musterstadt Hauptbahnhof", departures.get(0).getDestination());
        assertEquals("hbf", departures.get(0).getDestinationStation());
        assertEquals("Hauptbahnhof", departures.get(1).getDestination());
        assertEquals("hbf", departures.get(1).getDestinationStation());
        // a stop without a station goes by its name
        assertEquals(List.of("name:Müllerstraße", "hbf"),
                departures.get(1).getStops().stream().map(TransitCallDto::getStation).toList());
    }

    @Test
    void equallyNamedStopsWithoutAStationAreOneDirection() throws IOException {
        GtfsFixture feed = trips(
                "north,08:00:00,08:00:00,p1,1,0", "north,08:10:00,08:10:00,a,2,0",
                "south,09:00:00,09:00:00,p1,1,0", "south,09:10:00,09:10:00,b,3,0",
                "through,10:00:00,10:00:00,p1,1,0", "through,10:05:00,10:05:00,b,2,0",
                "through,10:10:00,10:10:00,end,3,0")
                .rows("stops.txt",
                        "a,Rathaus,49.03,12.0,0,,",
                        "b,Rathaus,49.0301,12.0,0,,");
        StopTimetable timetable = timetable(feed, NOW);

        List<TransitDestinationDto> destinations = filtered(timetable, NOW, Map.of()).getDestinations();

        assertEquals(List.of("name:Musterdorf Bahnhof", "name:Rathaus"),
                destinations.stream().map(TransitDestinationDto::getStation).toList());
        assertEquals(List.of("2026-12-23T08:00+01:00", "2026-12-23T09:00+01:00", "2026-12-23T10:00+01:00"),
                scheduled(filtered(timetable, NOW, Map.of("to", "name:Rathaus"))).subList(0, 3));
    }

    @Test
    void aBusThatLeftEarlyTakesNoPlaceFromThoseStillToCome() throws IOException {
        List<String> rows = new ArrayList<>();
        for (int minute = 10; minute <= 40; minute++) {
            rows.add("t" + minute + ",08:" + minute + ":00,08:" + minute + ":00,p1,1,0");
            rows.add("t" + minute + ",08:50:00,08:50:00,end,2,0");
        }
        StopTimetable timetable = timetable(trips(rows.toArray(String[]::new)), NOW);
        Map<Departures.RunId, Departures.Run> realtime = Map.of(
                new Departures.RunId("t10", LocalDate.of(2026, 12, 23)),
                new Departures.Run(false, Map.of(1, -1200), Map.of(), Set.of()));

        List<TransitDepartureDto> departures = Departures.at(timetable, realtime, NOW.plusSeconds(3600))
                .getDepartures();

        // the one that has left, then thirty to catch
        assertEquals(31, departures.size());
        assertEquals(id("t10|2026-12-23T07:10:00Z", MARKT), departures.get(0).getId());
        assertEquals(id("t40|2026-12-23T07:40:00Z", MARKT), departures.get(30).getId());
    }

    private static TransitLiveDto filtered(StopTimetable timetable, Instant now, Map<String, String> filter) {
        List<String> stops = List.copyOf(timetable.platforms().keySet());
        return Departures.answer(Departures.board(timetable, Map.of(), now), stops,
                DepartureFilter.of(filter, stops), now);
    }

    private static String id(String tripAndTime, TransitStopDto stop) {
        return tripAndTime + "|" + TimetableStore.key(stop);
    }

    private static List<String> scheduled(TransitLiveDto live) {
        return live.getDepartures().stream().map(departure -> departure.getScheduled().toString()).toList();
    }

    @Test
    void findsARarelyServedDirectionBehindTheNextThirtyAlsoWhereATripOnlyPasses() throws IOException {
        List<String> rows = new ArrayList<>();
        for (int minute = 10; minute <= 49; minute++) {
            rows.add("t" + minute + ",08:" + minute + ":00,08:" + minute + ":00,p1,1,0");
            rows.add("t" + minute + ",09:00:00,09:00:00,end,2,0");
        }
        rows.add("rare,20:00:00,20:00:00,p1,1,0");
        rows.add("rare,20:10:00,20:10:00,mid,2,0");
        rows.add("rare,20:20:00,20:20:00,far,3,0");
        StopTimetable timetable = timetable(trips(rows.toArray(String[]::new)), NOW);

        TransitLiveDto all = filtered(timetable, NOW, Map.of());
        assertEquals(30, all.getDepartures().size());
        // offered whatever is listed, one entry per station
        assertEquals(List.of("name:Musterdorf Bahnhof", "name:Musterdorf, Markt"),
                all.getDestinations().stream().map(TransitDestinationDto::getStation).toList());

        TransitLiveDto passing = filtered(timetable, NOW, Map.of("to", "name:Müllerstraße"));
        assertEquals("2026-12-23T20:00+01:00", scheduled(passing).get(0));
        assertTrue(passing.getDepartures().stream()
                .allMatch(departure -> departure.getDestinationStation().equals("name:Musterdorf, Markt")));
        assertEquals(scheduled(passing),
                scheduled(filtered(timetable, NOW, Map.of("to", "name:Musterdorf, Markt"))));
        assertTrue(filtered(timetable, NOW, Map.of("to", "gone")).getDepartures().isEmpty());
    }

    /**
     * Forty trips of bus 1 in the morning, then the rare ones: tram 1, and
     * "RE 1:a, b+c" to Bahnhof at 20:00 and to the far Markt at 21:00.
     */
    private static GtfsFixture rareLines() {
        List<String> rows = new ArrayList<>();
        for (int minute = 10; minute <= 49; minute++) {
            rows.add("t" + minute + ",08:" + minute + ":00,08:" + minute + ":00,p1,1,0");
            rows.add("t" + minute + ",09:00:00,09:00:00,end,2,0");
        }
        GtfsFixture feed = trips(rows.toArray(String[]::new));
        return feed
                .rows("routes.txt", "tram,1,,0", "rare,\"RE 1:a, b+c\",,2")
                .rows("trips.txt", "tram,daily,tram", "rare,daily,near", "rare,daily,away")
                .rows("stop_times.txt",
                        "tram,19:00:00,19:00:00,p1,1,0", "tram,19:10:00,19:10:00,end,2,0",
                        "near,20:00:00,20:00:00,p1,1,0", "near,20:10:00,20:10:00,end,2,0",
                        "away,21:00:00,21:00:00,p1,1,0", "away,21:10:00,21:10:00,far,2,0");
    }

    @Test
    void findsARareLineBehindTheNextThirtyAlsoWithDirectionAndStartTime() throws IOException {
        StopTimetable timetable = timetable(rareLines(), NOW);
        String rare = "RE 1:a, b+c";

        TransitLiveDto all = filtered(timetable, NOW, Map.of());
        assertTrue(all.getDepartures().stream().noneMatch(departure -> departure.getLine().equals(rare)));
        // what the kiosk offers is what it sends back
        assertEquals(List.of("1", rare), all.getStops().get(0).getLines());

        TransitLiveDto line = filtered(timetable, NOW, Map.of("line", rare));
        assertEquals(List.of("2026-12-23T20:00+01:00", "2026-12-23T21:00+01:00", "2026-12-24T20:00+01:00"),
                scheduled(line).subList(0, 3));
        assertTrue(line.getDepartures().stream().allMatch(departure -> departure.getLine().equals(rare)));
        assertEquals(all.getDestinations(), line.getDestinations());
        assertEquals(all.getStops(), line.getStops());

        assertEquals("2026-12-23T21:00+01:00", scheduled(filtered(timetable, NOW,
                Map.of("line", rare, "from", "2026-12-23T20:30"))).get(0));
        assertEquals(List.of("2026-12-24T21:00+01:00", "2026-12-25T21:00+01:00"), scheduled(filtered(timetable, NOW,
                Map.of("line", rare, "to", "name:Musterdorf, Markt", "from", "2026-12-24T08:00"))).subList(0, 2));
        // the line runs and the station is served, but not by it
        assertTrue(filtered(timetable, NOW, Map.of("line", "1", "to", "name:Musterdorf, Markt"))
                .getDepartures().isEmpty());
    }

    @Test
    void linesOfDifferentModesWithTheSameNameAreOne() throws IOException {
        TransitLiveDto live = filtered(timetable(rareLines(), NOW), NOW,
                Map.of("line", "1", "from", "2026-12-23T08:30"));

        // twenty buses, the tram, and the next morning
        assertEquals(List.of("BUS", "TRAM", "BUS"), live.getDepartures().subList(19, 22).stream()
                .map(TransitDepartureDto::getMode).toList());
    }

    @Test
    void startsAtTheChosenTimeUpToTheSeventhDayAndItsNight() throws IOException {
        StopTimetable timetable = timetable(GtfsFixture.feed(), NOW);

        assertEquals("2026-12-23T08:00+01:00",
                scheduled(filtered(timetable, NOW, Map.of("from", "2026-12-23T08:00"))).get(0));
        assertEquals("2026-12-24T08:00+01:00",
                scheduled(filtered(timetable, NOW, Map.of("from", "2026-12-23T08:30"))).get(0));
        // past the last of the seventh day: the morning after
        assertEquals("2026-12-31T08:00+01:00",
                scheduled(filtered(timetable, NOW, Map.of("from", "2026-12-30T23:30"))).get(0));
        // a time gone by is now, also yesterday's just after midnight
        assertEquals("2026-12-23T08:00+01:00",
                scheduled(filtered(timetable, NOW, Map.of("from", "2026-12-22T23:30"))).get(0));
    }

    @Test
    void readsTheStartTimeOnTheStopsClockWhenItChanges() throws IOException {
        GtfsFixture feed = trips(
                "a,01:45:00,01:45:00,p1,1,0", "a,01:55:00,01:55:00,end,2,0",
                "b,02:45:00,02:45:00,p1,1,0", "b,02:55:00,02:55:00,end,2,0",
                "c,03:45:00,03:45:00,p1,1,0", "c,03:55:00,03:55:00,end,2,0");
        // 27 March 2027: 02:30 does not exist the next night, and counts as 03:30
        Instant spring = Instant.parse("2027-03-27T12:00:00Z");
        assertEquals("2027-03-28T03:45+02:00",
                scheduled(filtered(timetable(feed, spring), spring, Map.of("from", "2027-03-28T02:30"))).get(0));

        // 30 October 2027: 02:30 comes twice the next night, and counts as the first
        Instant autumn = Instant.parse("2027-10-30T12:00:00Z");
        Instant first = filtered(timetable(feed, autumn), autumn, Map.of("from", "2027-10-31T02:30"))
                .getDepartures().get(0).getScheduled().toInstant();
        assertEquals(Instant.parse("2027-10-31T00:45:00Z"), first);
    }

    @Test
    void refusesWhatIsNoFilterOfTheScreen() throws IOException {
        StopTimetable timetable = timetable(GtfsFixture.feed(), NOW);
        for (Map<String, String> filter : List.of(
                Map.of("lines", "1"),
                Map.of("from", "2026-12-23T08:15"),
                Map.of("from", "2026-12-23T08:00:00"),
                Map.of("from", "2026-12-23T08:00Z"),
                Map.of("from", "2026-02-30T08:00"),
                Map.of("from", "2026-12-23T24:00"),
                Map.of("from", "2026-12-31T00:00"),
                Map.of("from", "2026-12-21T23:30"),
                Map.of("from", "+999999999-12-31T23:30"))) {
            WebApplicationException refused = assertThrows(WebApplicationException.class,
                    () -> filtered(timetable, NOW, filter), filter.toString());
            assertEquals(400, refused.getResponse().getStatus(), filter.toString());
        }
    }

    @Test
    void atNightTheFirstTripOfTheMorningIsNext() throws IOException {
        Instant night = Instant.parse("2026-12-23T22:00:00Z");

        assertEquals(Instant.parse("2026-12-24T07:00:00Z"), times(departures(GtfsFixture.feed(), night)).get(0));
    }

    @Test
    void aTripOfYesterdaysServiceDayStillLeavesAfterMidnight() throws IOException {
        GtfsFixture feed = trips(
                "late,25:30:00,25:30:00,p1,1,0", "late,25:40:00,25:40:00,end,2,0");
        Instant oneAm = Instant.parse("2026-12-23T00:00:00Z");

        assertEquals(List.of(Instant.parse("2026-12-23T00:30:00Z"), Instant.parse("2026-12-24T00:30:00Z")),
                times(departures(feed, oneAm)).subList(0, 2));
    }

    @Test
    void timesStayOnTheClockWhenItSpringsForward() throws IOException {
        GtfsFixture feed = trips(
                "day,08:00:00,08:00:00,p1,1,0", "day,08:10:00,08:10:00,end,2,0",
                "night,26:00:00,26:00:00,p1,1,0", "night,26:10:00,26:10:00,end,2,0");
        // 28 March 2027, 00:00 in Berlin
        Instant now = Instant.parse("2027-03-27T23:00:00Z");

        List<TransitDepartureDto> departures = departures(feed, now);

        // the night trip of the 27th: two hours after midnight, which the clock calls 03:00
        assertEquals("2027-03-28T03:00+02:00", departures.get(0).getScheduled().toString());
        assertEquals("2027-03-28T08:00+02:00", departures.get(1).getScheduled().toString());
    }

    @Test
    void timesStayOnTheClockWhenItFallsBack() throws IOException {
        // 31 October 2027, 00:00 in Berlin
        Instant now = Instant.parse("2027-10-30T22:00:00Z");

        assertEquals("2027-10-31T08:00+01:00",
                departures(GtfsFixture.feed(), now).get(0).getScheduled().toString());
    }

    @Test
    void followsWeekdaysAndExceptions() throws IOException {
        GtfsFixture feed = GtfsFixture.feed()
                .table("calendar.txt",
                        "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date",
                        "daily,0,0,1,0,0,0,0,20260101,20261231")
                .table("calendar_dates.txt", "service_id,date,exception_type",
                        "daily,20261223,2", "daily,20261226,1");

        // Saturday by exception, then Wednesday the 30th
        assertEquals(List.of(Instant.parse("2026-12-26T07:00:00Z"), Instant.parse("2026-12-30T07:00:00Z")),
                times(departures(feed, NOW)));
    }

    @Test
    void runsByExceptionDatesAlone() throws IOException {
        GtfsFixture feed = GtfsFixture.feed().without("calendar.txt")
                .table("calendar_dates.txt", "service_id,date,exception_type", "daily,20261224,1");

        assertEquals(List.of(Instant.parse("2026-12-24T07:00:00Z")), times(departures(feed, NOW)));
    }

    @Test
    void nothingDepartsWhereATripEndsOrNobodyMayBoard() throws IOException {
        GtfsFixture feed = trips(
                "arriving,08:00:00,08:00:00,end,1,0", "arriving,08:10:00,08:10:00,p1,2,0",
                "setDown,08:00:00,08:00:00,p1,1,1", "setDown,08:10:00,08:10:00,end,2,0");

        assertTrue(departures(feed, NOW).isEmpty());
    }

    @Test
    void aMoveBetweenPlatformsIsOneDeparture() throws IOException {
        GtfsFixture feed = trips(
                "t,08:00:00,08:00:00,p1,1,0", "t,08:02:00,08:03:00,p2,2,0", "t,08:10:00,08:10:00,end,3,0");

        List<TransitDepartureDto> departures = departures(feed, NOW);

        assertEquals(Instant.parse("2026-12-23T07:03:00Z"), times(departures).get(0));
        assertEquals(Instant.parse("2026-12-24T07:03:00Z"), times(departures).get(1));
    }

    @Test
    void appliesDelaysAndCancellationsToTheirServiceDayOnly() throws IOException {
        StopTimetable timetable = timetable(GtfsFixture.feed(), NOW);
        Map<Departures.RunId, Departures.Run> realtime = Map.of(
                new Departures.RunId("t1", LocalDate.of(2026, 12, 23)),
                new Departures.Run(false, Map.of(1, 240), Map.of(2, 120), Set.of()),
                new Departures.RunId("t1", LocalDate.of(2026, 12, 24)),
                new Departures.Run(true, Map.of(), Map.of(), Set.of()),
                new Departures.RunId("t1", LocalDate.of(2026, 12, 25)),
                new Departures.Run(false, Map.of(1, 0), Map.of(), Set.of()));
        // two minutes after the planned time: the delayed bus is still to come
        Instant now = Instant.parse("2026-12-23T07:02:00Z");

        List<TransitDepartureDto> departures = Departures.at(timetable, realtime, now).getDepartures();

        TransitDepartureDto late = departures.get(0);
        assertEquals(Instant.parse("2026-12-23T07:00:00Z"), late.getScheduled().toInstant());
        assertEquals(Instant.parse("2026-12-23T07:04:00Z"), late.getExpected().toInstant());
        assertEquals(Instant.parse("2026-12-23T07:07:00Z"), late.getStops().get(0).getTime().toInstant());
        assertTrue(departures.get(1).getCancelled());
        assertTrue(departures.subList(2, departures.size()).stream().noneMatch(TransitDepartureDto::getCancelled));
        // reported on schedule is not the same as nothing reported
        assertTrue(late.getRealtime());
        assertTrue(departures.get(2).getRealtime());
        assertTrue(departures.subList(3, departures.size()).stream().noneMatch(TransitDepartureDto::getRealtime));
    }

    @Test
    void aTripThatLosesItsEndGoesToTheLastStopItStillServes() throws IOException {
        StopTimetable timetable = timetable(GtfsFixture.feed(), NOW);
        Map<Departures.RunId, Departures.Run> realtime = Map.of(
                new Departures.RunId("t1", LocalDate.of(2026, 12, 23)),
                new Departures.Run(false, Map.of(), Map.of(), Set.of(3)),
                new Departures.RunId("t1", LocalDate.of(2026, 12, 24)),
                new Departures.Run(false, Map.of(), Map.of(), Set.of(2, 3)));

        List<TransitDepartureDto> departures = Departures.at(timetable, realtime, NOW).getDepartures();

        TransitDepartureDto shortened = departures.get(0);
        assertEquals("Müllerstraße", shortened.getDestination());
        assertTrue(shortened.getEndsEarly());
        assertTrue(!shortened.getCancelled());
        assertEquals(List.of("Müllerstraße"),
                shortened.getStops().stream().map(TransitCallDto::getName).toList());
        // nothing left after the guests' stop: there is no such departure
        TransitDepartureDto gone = departures.get(1);
        assertTrue(gone.getCancelled());
        assertTrue(!gone.getEndsEarly());
        assertEquals("Musterdorf Bahnhof", gone.getDestination());
        assertTrue(!departures.get(2).getEndsEarly());

        // the cancelled one stays listed for a stop it only would have passed
        List<String> stops = List.copyOf(timetable.platforms().keySet());
        List<TransitDepartureDto> towards = Departures.answer(Departures.board(timetable, realtime, NOW), stops,
                DepartureFilter.of(Map.of("to", "name:Müllerstraße"), stops), NOW).getDepartures();
        assertEquals(gone.getId(), towards.get(1).getId());
        assertTrue(towards.get(1).getCancelled());
    }

    @Test
    void aTimetableHoldsForThirtyDaysAfterItsBuild() throws IOException {
        StopTimetable timetable = timetable(GtfsFixture.feed(), NOW);
        Instant last = NOW.plus(Duration.ofDays(30)).minusSeconds(1);

        assertTrue(!Departures.at(timetable, Map.of(), last).getDepartures().isEmpty());
        TransitLiveDto expired = Departures.at(timetable, Map.of(), last.plusSeconds(1));
        assertNull(expired.getAsOf());
        assertTrue(expired.getDepartures().isEmpty());
        assertNull(Departures.at(null, Map.of(), NOW).getAsOf());
    }

    /** The stored stops' answer; without any picked, as a kiosk that names none gets it. */
    private TransitLiveDto picked(GtfsFixture feed, List<TransitStopDto> stored, TransitStopDto... picked)
            throws IOException {
        StopTimetable timetable = TimetableImport.read(feed.zip(directory), stored, NOW, GtfsZip.Limits.DEFAULT)
                .orElseThrow();
        List<String> keys = stored.stream().map(TimetableStore::key).toList();
        Map<String, String> filter = picked.length == 0 ? Map.of()
                : Map.of("stops", String.join(",", keys(picked)));
        return Departures.answer(Departures.board(timetable, Map.of(), NOW), keys,
                DepartureFilter.of(filter, keys), NOW);
    }

    private static List<String> keys(TransitStopDto... stops) {
        return Stream.of(stops).map(TimetableStore::key).toList();
    }

    private static List<String> stops(TransitLiveDto live) {
        return live.getDepartures().stream().map(TransitDepartureDto::getStop).toList();
    }

    private static List<String> stations(TransitLiveDto live) {
        return live.getDestinations().stream().map(TransitDestinationDto::getStation).toList();
    }

    @Test
    void mergesThePickedStopsByTimeAndListsATripOncePerStop() throws IOException {
        TransitLiveDto live = picked(GtfsFixture.feed(), List.of(APART, MID, MARKT), MARKT, APART, MID);

        // 08:00, 08:06 and 09:00, whatever the order of the stops
        assertEquals(keys(MARKT, MID, APART), stops(live).subList(0, 3));
        assertEquals(id("t1|2026-12-23T07:00:00Z", MARKT), live.getDepartures().get(0).getId());
        assertEquals(id("t1|2026-12-23T07:06:00Z", MID), live.getDepartures().get(1).getId());
        assertEquals(List.of("name:Musterdorf Bahnhof", "name:Musterdorf, Markt"), stations(live));
    }

    @Test
    void withoutAPickTheFirstStopAloneNamesDeparturesAndDestinations() throws IOException {
        TransitLiveDto live = picked(GtfsFixture.feed(), List.of(APART, MARKT));

        assertTrue(stops(live).stream().allMatch(TimetableStore.key(APART)::equals));
        assertEquals(List.of("name:Musterdorf, Markt"), stations(live));
        // the lines of every stop, whatever is picked
        assertEquals(keys(APART, MARKT), live.getStops().stream().map(TransitStopLinesDto::getKey).toList());
        assertEquals(List.of("1"), live.getStops().get(1).getLines());
    }

    @Test
    void neighbouringStopsBothListATripLeavingThemInTheSameMinute() throws IOException {
        // two platforms of the first stop, then the second: each stop's last call counts
        GtfsFixture feed = trips(
                "t,08:00:00,08:00:00,p1,1,0", "t,08:00:00,08:00:00,p2,2,0",
                "t,08:00:00,08:00:00,mid,3,0", "t,08:10:00,08:10:00,end,4,0");

        List<TransitDepartureDto> departures = picked(feed, List.of(MARKT, MID), MARKT, MID).getDepartures();

        assertEquals(List.of(id("t|2026-12-23T07:00:00Z", MARKT), id("t|2026-12-23T07:00:00Z", MID)),
                departures.subList(0, 2).stream().map(TransitDepartureDto::getId).toList());
        assertEquals("2", departures.get(0).getPlatform());
    }

    @Test
    void aStopWithoutDataHasNoLinesAndAloneNothingToShow() throws IOException {
        List<TransitStopDto> stored = List.of(MARKT, UNKNOWN);

        TransitLiveDto alone = picked(GtfsFixture.feed(), stored, UNKNOWN);
        TransitLiveDto both = picked(GtfsFixture.feed(), stored, UNKNOWN, MARKT);

        assertNull(alone.getAsOf());
        assertTrue(alone.getDepartures().isEmpty());
        assertEquals(Arrays.asList(List.of("1"), null),
                alone.getStops().stream().map(TransitStopLinesDto::getLines).toList());
        assertEquals(NOW, both.getAsOf().toInstant());
        assertTrue(!both.getDepartures().isEmpty());
    }

    @Test
    void aStopWithDataWhereNothingLeavesHasNoLinesInsteadOfUnknownOnes() throws IOException {
        // the last call of every trip
        TransitStopDto end = GtfsFixture.stop("Musterdorf Bahnhof", 49.02, 12.0);

        TransitLiveDto live = picked(trips(
                "t,08:00:00,08:00:00,p1,1,0", "t,08:10:00,08:10:00,end,2,0"), List.of(MARKT, end, UNKNOWN), end);

        assertEquals(NOW, live.getAsOf().toInstant());
        assertTrue(live.getDepartures().isEmpty());
        assertTrue(live.getDestinations().isEmpty());
        assertEquals(Arrays.asList(List.of("1"), List.of(), null),
                live.getStops().stream().map(TransitStopLinesDto::getLines).toList());
        // an outdated timetable knows nothing any more
        TransitLiveDto without = Departures.answer(Departures.board(null, Map.of(), NOW), List.of("key"),
                DepartureFilter.all(List.of("key")), NOW);
        assertNull(without.getStops().get(0).getLines());
    }

    @Test
    void sortsTheLinesOfAStopNaturallyAndNamesEachOnce() throws IOException {
        GtfsFixture feed = trips(
                "a,08:00:00,08:00:00,p1,1,0", "a,08:10:00,08:10:00,end,2,0",
                "b,09:00:00,09:00:00,p1,1,0", "b,09:10:00,09:10:00,end,2,0",
                "c,10:00:00,10:00:00,p1,1,0", "c,10:10:00,10:10:00,end,2,0",
                "d,11:00:00,11:00:00,p1,1,0", "d,11:10:00,11:10:00,end,2,0")
                .table("routes.txt", "route_id,route_short_name,route_long_name,route_type",
                        "r10,10,,3", "r2,2,,3", "n1,N1,,3")
                .table("trips.txt", "route_id,service_id,trip_id",
                        "r10,daily,a", "n1,daily,b", "r2,daily,c", "r10,daily,d");

        assertEquals(List.of("2", "10", "N1"), picked(feed, List.of(MARKT)).getStops().get(0).getLines());
    }

    /** The lines of each destination. */
    private static Map<String, List<String>> linesTo(TransitLiveDto live) {
        return live.getDestinations().stream()
                .collect(Collectors.toMap(TransitDestinationDto::getStation, TransitDestinationDto::getLines));
    }

    /**
     * From Markt: line 10 over Müllerstraße to Bahnhof, line 2 only to
     * Müllerstraße, tram and bus 5 to Bahnhof, line 3 to Anderswo. Line 7 calls
     * at Markt on the way from Bahnhof to Müllerstraße. Line 9 only leaves
     * Müllerstraße, over Anderswo to the far Markt.
     */
    private static GtfsFixture linkedLines() {
        return trips(
                "ten,08:00:00,08:00:00,p1,1,0", "ten,08:05:00,08:05:00,mid,2,0", "ten,08:10:00,08:10:00,end,3,0",
                "two,09:00:00,09:00:00,p1,1,0", "two,09:05:00,09:05:00,mid,2,0",
                "bus,10:00:00,10:00:00,p1,1,0", "bus,10:10:00,10:10:00,end,2,0",
                "tram,11:00:00,11:00:00,p1,1,0", "tram,11:10:00,11:10:00,end,2,0",
                "seven,12:00:00,12:00:00,end,1,0", "seven,12:05:00,12:05:00,p1,2,0",
                "seven,12:10:00,12:10:00,mid,3,0",
                "nine,13:00:00,13:00:00,mid,1,0", "nine,13:30:00,13:30:00,other,2,0",
                "nine,14:00:00,14:00:00,far,3,0",
                "three,15:00:00,15:00:00,p1,1,0", "three,15:30:00,15:30:00,other,2,0")
                .table("routes.txt", "route_id,route_short_name,route_long_name,route_type",
                        "r10,10,,3", "r2,2,,3", "r5,5,,3", "t5,5,,0", "r7,7,,3", "r9,9,,3", "r3,3,,3")
                .table("trips.txt", "route_id,service_id,trip_id",
                        "r10,daily,ten", "r2,daily,two", "r5,daily,bus", "t5,daily,tram", "r7,daily,seven",
                        "r9,daily,nine", "r3,daily,three");
    }

    private static final String BAHNHOF = "name:Musterdorf Bahnhof";
    private static final String MUELLER = "name:Müllerstraße";
    private static final String ANDERSWO = "name:Anderswo";
    private static final String FAR = "name:Musterdorf, Markt";

    @Test
    void aDestinationNamesTheLinesThatEndThereOrCallThereOnTheWay() throws IOException {
        // 7 has been to Bahnhof before; the two lines 5 are one
        assertEquals(Map.of(BAHNHOF, List.of("5", "10"), MUELLER, List.of("2", "7", "10"), ANDERSWO, List.of("3")),
                linesTo(picked(linkedLines(), List.of(MARKT, MID))));
    }

    @Test
    void theLinesOfADestinationAreThoseFromAllPickedStops() throws IOException {
        List<TransitStopDto> stored = List.of(MARKT, MID);

        assertEquals(Map.of(BAHNHOF, List.of("10"), FAR, List.of("9")),
                linesTo(picked(linkedLines(), stored, MID)));
        // 9 passes Anderswo, where only a trip of the other stop ends
        assertEquals(Map.of(BAHNHOF, List.of("5", "10"), MUELLER, List.of("2", "7", "10"),
                ANDERSWO, List.of("3", "9"), FAR, List.of("9")),
                linesTo(picked(linkedLines(), stored, MID, MARKT)));
    }

    @Test
    void exactlyTheOfferedPairsHaveATripAndNoFilterChangesThem() throws IOException {
        StopTimetable timetable = timetable(linkedLines(), NOW);
        TransitLiveDto all = filtered(timetable, NOW, Map.of());

        for (TransitDestinationDto destination : all.getDestinations()) {
            for (String line : all.getStops().get(0).getLines()) {
                TransitLiveDto pair = filtered(timetable, NOW, Map.of("line", line, "to", destination.getStation(),
                        "from", "2026-12-24T12:00"));
                assertEquals(destination.getLines().contains(line), !pair.getDepartures().isEmpty(),
                        line + " to " + destination.getStation());
                assertEquals(all.getDestinations(), pair.getDestinations());
            }
        }
    }

    @Test
    void realtimeTakesNoLineFromADestinationAndNamesThoseOfAnEarlyEnd() throws IOException {
        StopTimetable timetable = timetable(GtfsFixture.feed(), NOW);
        // the last call today, both tomorrow
        Map<Departures.RunId, Departures.Run> realtime = Map.of(
                new Departures.RunId("t1", LocalDate.of(2026, 12, 23)),
                new Departures.Run(false, Map.of(), Map.of(), Set.of(3)),
                new Departures.RunId("t1", LocalDate.of(2026, 12, 24)),
                new Departures.Run(false, Map.of(), Map.of(), Set.of(2, 3)));

        assertEquals(Map.of(BAHNHOF, List.of("1"), MUELLER, List.of("1")),
                linesTo(Departures.at(timetable, realtime, NOW)));
    }
}
