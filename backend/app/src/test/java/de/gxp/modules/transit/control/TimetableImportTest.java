package de.gxp.modules.transit.control;

import static de.gxp.modules.transit.control.GtfsFixture.LAT;
import static de.gxp.modules.transit.control.GtfsFixture.LON;
import static de.gxp.modules.transit.control.GtfsFixture.STOP;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import de.gxp.api.model.TransitStopDto;

class TimetableImportTest {

    private static final Instant BUILT = Instant.parse("2026-12-20T00:00:00Z");

    @TempDir
    Path directory;

    private Optional<StopTimetable> read(Path zip, GtfsZip.Limits limits) throws IOException {
        return GtfsFixture.read(zip, GtfsFixture.stops(), BUILT, limits);
    }

    private Optional<StopTimetable> read(GtfsFixture feed) throws IOException {
        return read(feed.zip(directory), GtfsZip.Limits.DEFAULT);
    }

    @Test
    void keepsTheWholeWayOfTheTripsCallingAtAnyPlatform() throws IOException {
        GtfsFixture feed = GtfsFixture.feed()
                .rows("trips.txt", "r1,daily,t2")
                // out of order, from the second platform
                .rows("stop_times.txt", "t2,25:10:00,25:10:00,end,7,0", "t2,25:00:00,25:00:00,p2,3,0");

        StopTimetable timetable = read(feed).orElseThrow();

        assertEquals(Set.of("st", "p1", "p2"), timetable.owners().keySet());
        assertEquals(List.of("t1", "t2"), timetable.trips().stream().map(StopTimetable.Trip::id).toList());
        assertEquals(List.of(3, 7),
                timetable.trips().get(1).calls().stream().map(StopTimetable.Call::sequence).toList());
        assertEquals(25 * 3600, timetable.trips().get(1).calls().get(0).departure());
        // those called at, and the stop's own
        assertEquals(Set.of("st", "p1", "p2", "mid", "end"), timetable.stops().keySet());
    }

    @Test
    void isEmptyWhenTheFeedNoLongerKnowsTheStop() throws IOException {
        Path zip = GtfsFixture.feed().zip(directory);

        assertTrue(GtfsFixture.read(zip, List.of(GtfsFixture.stop("Verschwunden", LAT, LON)), BUILT,
                GtfsZip.Limits.DEFAULT).isEmpty());
    }

    @Test
    void keepsEveryTripOnceForAllStopsAndLeavesOutTheUnknownOnes() throws IOException {
        TransitStopDto markt = GtfsFixture.stop(STOP, LAT, LON);
        TransitStopDto onTheWay = GtfsFixture.stop("Müllerstraße", 49.01, LON);
        TransitStopDto apart = GtfsFixture.stop("Anderswo", 49.5, 12.5);
        TransitStopDto unknown = GtfsFixture.stop("Verschwunden", LAT, LON);

        StopTimetable timetable = GtfsFixture.read(GtfsFixture.feed().zip(directory),
                List.of(unknown, markt, onTheWay, apart), BUILT, GtfsZip.Limits.DEFAULT).orElseThrow();

        assertEquals(List.of(TimetableStore.key(markt), TimetableStore.key(onTheWay), TimetableStore.key(apart)),
                List.copyOf(timetable.platforms().keySet()));
        assertEquals(List.of(Set.of("st", "p1", "p2"), Set.of("mid"), Set.of("other")),
                List.copyOf(timetable.platforms().values()));
        assertEquals(List.of("t1", "elsewhere"), timetable.trips().stream().map(StopTimetable.Trip::id).toList());
    }

    @Test
    void givesAPlatformTwoStopsClaimToTheEarlierOne() throws IOException {
        // another name, the same station
        TransitStopDto markt = GtfsFixture.stop(STOP, LAT, LON);
        TransitStopDto platform = GtfsFixture.stop("Markt Steig B", 49.0002, LON);
        Path zip = GtfsFixture.feed().zip(directory);
        Set<String> station = Set.of("st", "p1", "p2");

        for (List<TransitStopDto> stops : List.of(List.of(markt, platform), List.of(platform, markt))) {
            StopTimetable timetable = GtfsFixture.read(zip, stops, BUILT, GtfsZip.Limits.DEFAULT).orElseThrow();

            assertEquals(List.of(station, Set.of()), List.copyOf(timetable.platforms().values()));
        }
    }

    @Test
    void countsTheTripsAndStopTimesOfAllStopsTogether() throws IOException {
        Path zip = GtfsFixture.feed().zip(directory);
        List<TransitStopDto> both = List.of(GtfsFixture.stop(STOP, LAT, LON), GtfsFixture.stop("Anderswo", 49.5, 12.5));
        long big = 1 << 20;

        assertTrue(GtfsFixture.read(zip, both, BUILT, new GtfsZip.Limits(big, big, 200, 3, 2, 5)).isPresent());
        for (GtfsZip.Limits tight : List.of(
                new GtfsZip.Limits(big, big, 200, 3, 1, 5),
                new GtfsZip.Limits(big, big, 200, 3, 2, 4))) {
            assertThrows(GtfsException.class, () -> GtfsFixture.read(zip, both, BUILT, tight), tight.toString());
        }
    }

    @Test
    void stopsAtEveryLimit() throws IOException {
        Path zip = GtfsFixture.feed().rows("trips.txt", "r1,daily,t2")
                .rows("stop_times.txt", "t2,09:00:00,09:00:00,p1,1,0")
                .zip(directory);
        long big = 1 << 20;

        assertTrue(read(zip, new GtfsZip.Limits(big, big, 200, 3, 2, 4)).isPresent());
        for (GtfsZip.Limits tight : List.of(
                new GtfsZip.Limits(100, big, 200, 3, 2, 4),
                new GtfsZip.Limits(big, 100, 200, 3, 2, 4),
                new GtfsZip.Limits(big, big, 50, 3, 2, 4),
                new GtfsZip.Limits(big, big, 200, 2, 2, 4),
                new GtfsZip.Limits(big, big, 200, 3, 1, 4),
                new GtfsZip.Limits(big, big, 200, 3, 2, 3))) {
            assertThrows(GtfsException.class, () -> read(zip, tight), tight.toString());
        }
    }

    @Test
    void refusesABrokenArchive() throws IOException {
        byte[] whole = Files.readAllBytes(GtfsFixture.feed().zip(directory));
        Path cut = Files.write(directory.resolve("cut.zip"), Arrays.copyOf(whole, whole.length / 2));

        assertThrows(IOException.class, () -> read(cut, GtfsZip.Limits.DEFAULT));
    }

    @Test
    void refusesAFeedWithoutANeededTableOrWithUnreadableValues() {
        assertThrows(GtfsException.class, () -> read(GtfsFixture.feed().without("trips.txt")));
        assertThrows(GtfsException.class, () -> read(GtfsFixture.feed().without("calendar.txt")));
        assertThrows(GtfsException.class,
                () -> read(GtfsFixture.feed().rows("stop_times.txt", "t1,soon,soon,end,9,0")));
        assertThrows(GtfsException.class,
                () -> read(GtfsFixture.feed().rows("stop_times.txt", "t1,09:00:00,09:00:00,end,last,0")));
    }

    /** One trip per line from the stop to the end, on a train unless the type is given. */
    private StopTimetable lines(GtfsFixture feed, String... routes) throws IOException {
        feed.table("trips.txt", "route_id,service_id,trip_id");
        feed.table("stop_times.txt", "trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type");
        for (String route : routes) {
            String id = route.substring(0, route.indexOf(','));
            feed.rows("trips.txt", id + ",daily," + id);
            feed.rows("stop_times.txt", id + ",08:00:00,08:00:00,p2,1,0", id + ",09:00:00,09:00:00,end,2,0");
        }
        return read(feed.rows("routes.txt", routes)).orElseThrow();
    }

    private static List<String> names(StopTimetable timetable) {
        return timetable.trips().stream().map(StopTimetable.Trip::line).toList();
    }

    private static GtfsFixture agencies() {
        return GtfsFixture.feed()
                .table("agency.txt", "agency_id,agency_name,agency_url,agency_timezone",
                        "far,DB Fernverkehr AG,http://localhost,Europe/Berlin",
                        "shared,DB Fernverkehr (Codesharing),http://localhost,Europe/Berlin",
                        "fr,SNCF,http://localhost,Europe/Berlin",
                        "at,ÖBB,http://localhost,Europe/Berlin")
                .table("routes.txt", "route_id,agency_id,route_short_name,route_long_name,route_type");
    }

    /** Of a platform with another name than the stored stop, as the trains' platforms have. */
    @Test
    void keepsTheRegionalTrainsAndLeavesOutTheLongDistanceOnes() throws IOException {
        StopTimetable timetable = lines(agencies(),
                "r1,at,RE50,,2", "r2,at,S1,,2", "r3,shared,IC56,,2", "r4,at,1,,2", "r5,at,,Weißeritztalbahn,2",
                // a number alone says nothing: these are long-distance trains of another agency
                "r6,at,83,,2", "r7,fr,90,,2",
                "f1,far,ICE 24,,2", "f2,fr,ICE,,100", "f3,at,FLX10,,2", "f4,fr,83,,2", "f5,far,Sylt,,2",
                "f6,at,,NJ 40,2", "f7,at,X,,102", "f8,at,90,,2");

        assertEquals(List.of("RE50", "S1", "IC56", "1", "Weißeritztalbahn", "83", "90"), names(timetable));
        assertEquals(List.of("REGIONAL_RAIL", "SUBURBAN", "RAIL", "RAIL", "RAIL", "RAIL", "RAIL"),
                timetable.trips().stream().map(StopTimetable.Trip::mode).toList());
    }

    @Test
    void whatIsNoTrainMayBeNamedLikeALongDistanceOne() throws IOException {
        assertEquals(List.of("90", "EC", "Nachtbus"),
                names(lines(agencies(), "b1,at,90,,3", "b2,at,EC,,3", "b3,far,Nachtbus,,3")));
    }

    @Test
    void theAgencyMayBeNamedWithoutItsId() throws IOException {
        for (String[] agency : new String[][] {
                { "agency_name,agency_url,agency_timezone", "DB Fernverkehr AG,http://localhost,Europe/Berlin" },
                { "agency_id,agency_name,agency_url,agency_timezone",
                        "far,DB Fernverkehr AG,http://localhost,Europe/Berlin" } }) {
            GtfsFixture feed = GtfsFixture.feed().table("agency.txt", agency)
                    .table("routes.txt", "route_id,route_short_name,route_long_name,route_type");

            assertEquals(List.of("5"), names(lines(feed, "r1,Sylt,,2", "r2,5,,3")));
        }
    }

    @Test
    void aStopWithLongDistanceTrainsOnlyHasNoDepartures() throws IOException {
        StopTimetable timetable = lines(agencies(), "f1,far,ICE 24,,2");

        assertEquals(List.of(), timetable.trips());
        assertTrue(timetable.serves(TimetableStore.key(GtfsFixture.stops().getFirst())));
        assertEquals(List.of(), Departures.at(timetable, Map.of(), BUILT).getDepartures());
    }

    @Test
    void namesTheModeOfTransport() {
        assertEquals("BUS", TimetableImport.mode(3, "1"));
        assertEquals("BUS", TimetableImport.mode(704, "S1"));
        assertEquals("SUBURBAN", TimetableImport.mode(2, "S1"));
        assertEquals("REGIONAL_RAIL", TimetableImport.mode(2, "RE 2"));
        assertEquals("REGIONAL_RAIL", TimetableImport.mode(106, "ag"));
        assertEquals("RAIL", TimetableImport.mode(2, "ag"));
        assertEquals("TRAM", TimetableImport.mode(900, "4"));
        assertEquals("OTHER", TimetableImport.mode(1700, ""));
    }
}
