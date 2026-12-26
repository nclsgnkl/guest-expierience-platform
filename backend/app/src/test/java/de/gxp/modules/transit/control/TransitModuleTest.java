package de.gxp.modules.transit.control;

import static de.gxp.modules.transit.control.GtfsFixture.LAT;
import static de.gxp.modules.transit.control.GtfsFixture.LON;
import static de.gxp.modules.transit.control.GtfsFixture.STOP;
import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.aMapWithSize;
import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.greaterThan;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.logging.LogRecord;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import de.gxp.api.model.TransitLiveDto;
import de.gxp.api.model.TransitModuleContentDto;
import de.gxp.api.model.TransitStopDto;
import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.LogSweep;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.MenuFixtures;
import de.gxp.modulehost.control.ModuleHostControl;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;
import io.restassured.response.ExtractableResponse;
import io.restassured.response.Response;
import io.restassured.response.ValidatableResponse;
import io.restassured.specification.RequestSpecification;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** The departures from the loading of the timetable to the kiosk, against a fake source. */
@QuarkusTest
@TestProfile(TransitModuleTest.FakeSource.class)
class TransitModuleTest {

    public static class FakeSource implements QuarkusTestProfile {
        @Override
        public Map<String, String> getConfigOverrides() {
            try (ServerSocket free = new ServerSocket(0, 1, InetAddress.getLoopbackAddress());
                    ServerSocket other = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
                return Map.of("gxp.transit.static-url",
                        "http://127.0.0.1:" + free.getLocalPort() + "/latest.zip",
                        "gxp.transit.realtime-url",
                        "http://127.0.0.1:" + other.getLocalPort() + "/realtime.pb");
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
        }
    }

    private static final String PATH = "/api/manager/modules/transit";
    private static final String GUEST = "menu.items.find { it.key == 'transit' }.module";

    @Inject
    EntityManager entityManager;

    @Inject
    TimetableLoader loader;

    @Inject
    TimetableStore store;

    @Inject
    RealtimeLoader realtime;

    @Inject
    ModuleHostControl host;

    @Inject
    TransitModuleControl control;

    @ConfigProperty(name = "gxp.transit.static-url")
    String url;

    @ConfigProperty(name = "gxp.transit.realtime-url")
    String realtimeUrl;

    @TempDir
    Path directory;

    private FakeFeedServer server;
    private String token;
    private String deviceToken;
    private long auditMark;

    @BeforeEach
    void seed() throws IOException {
        TransitTables.clear(entityManager);
        loader.forgetFailure();
        realtime.forget();
        server = new FakeFeedServer(URI.create(url).getPort());
        server.serve(GtfsFixture.feed(), directory, "\"v1\"");
        token = ManagerFixtures.login();
        auditMark = ((Number) entityManager.createNativeQuery("select coalesce(max(id), 0) from audit_entry")
                .getSingleResult()).longValue();
        long roomId = ((Number) entityManager.createNativeQuery("select id from room where code = '1'")
                .getSingleResult()).longValue();
        deviceToken = DeviceFixtures.seedDevice(entityManager, roomId, "Transit-Kiosk");
        // the section ships disabled
        sql("update menu_item_config set enabled = true where room_id is null and menu_item_key = 'transit'");
    }

    @AfterEach
    void cleanUp() {
        server.release();
        TransitTables.awaitIdle(loader);
        server.close();
        DeviceFixtures.deleteDevice(entityManager, deviceToken);
        sql("delete from widget_config");
        sql("delete from module_content");
        sql("delete from audit_entry where id > " + auditMark);
        sql("delete from menu_item_config where menu_item_key = 'transit'");
        MenuFixtures.restoreCatalogueOptOut(entityManager);
        TransitTables.clear(entityManager);
        loader.forgetFailure();
    }

    private void sql(String statement) {
        QuarkusTransaction.requiringNew()
                .run(() -> entityManager.createNativeQuery(statement).executeUpdate());
    }

    private long count(String table) {
        return ((Number) entityManager.createNativeQuery("select count(*) from " + table).getSingleResult())
                .longValue();
    }

    private RequestSpecification admin() {
        return given().header("Authorization", "Bearer " + token).contentType("application/json");
    }

    private static Map<String, Object> stop(String name, double lat) {
        return new HashMap<>(Map.of("name", name, "lat", lat, "lon", LON));
    }

    private ValidatableResponse put(Map<String, Object> body) {
        return admin().body(body).when().put(PATH).then();
    }

    @SafeVarargs
    private ValidatableResponse putStops(Map<String, Object>... stops) {
        return put(Map.of("stops", List.of(stops)));
    }

    /** A second stop of the fixture, with a trip of its own. */
    private static Map<String, Object> apart() {
        return new HashMap<>(Map.of("name", "Anderswo", "lat", 49.5, "lon", 12.5));
    }

    /** Stores the fixture's stop and waits for its timetable. */
    private void loaded() {
        loaded(stop(STOP, LAT));
    }

    @SafeVarargs
    private void loaded(Map<String, Object>... stops) {
        putStops(stops).statusCode(200);
        TransitTables.awaitIdle(loader);
    }

    private void shownStop(String name) {
        given().header("Authorization", "Bearer " + deviceToken).when().get("/api/guest/content")
                .then().statusCode(200)
                .body(GUEST + ".stops[0].name", equalTo(name));
    }

    private void nightly() {
        host.runNightly();
        TransitTables.awaitIdle(loader);
    }

    private ValidatableResponse status() {
        return admin().when().get(PATH + "/timetable").then().statusCode(200);
    }

    private ValidatableResponse search(String query) {
        return admin().queryParam("query", query).when().get(PATH + "/stops").then();
    }

    private ValidatableResponse searchIn(String query, String region) {
        return admin().queryParam("query", query).queryParam("region", region).when().get(PATH + "/stops").then();
    }

    private ValidatableResponse data() {
        return given().header("Authorization", "Bearer " + deviceToken)
                .when().get("/api/guest/modules/transit/data")
                .then();
    }

    private ValidatableResponse showsLine(String line) {
        return data().statusCode(200)
                .body("asOf", notNullValue())
                .body("departures[0].line", equalTo(line));
    }

    private ValidatableResponse unavailable() {
        return data().statusCode(200).body("asOf", nullValue()).body("departures", hasSize(0));
    }

    private static GtfsFixture line(String line) {
        return GtfsFixture.feed().table("routes.txt", "route_id,route_short_name,route_long_name,route_type",
                "r1," + line + ",,3");
    }

    @Test
    void theFirstSearchStartsLoadingAndThenFindsStops() {
        put(Map.of("region", "Musterdorf")).statusCode(200);
        status().body("loading", equalTo(false)).body("checkedAt", nullValue());
        assertTrue(server.requests.isEmpty(), "saving a region loads nothing");

        server.hold();
        search("markt").statusCode(503).body("code", equalTo("transit-timetable-loading"));
        status().body("loading", equalTo(true));
        server.release();
        TransitTables.awaitIdle(loader);

        search(" Markt Musterdorf ").statusCode(200)
                .body("$", hasSize(2))
                .body("[0].name", equalTo(STOP))
                .body("[0].lat", equalTo((float) LAT))
                .body("[0].area", equalTo("2,2 km"))
                .body("[1].area", equalTo("109,0 km"));
        search("muellerstr").statusCode(200).body("[0].name", equalTo("Müllerstraße"));
        status().body("loading", equalTo(false))
                .body("checkedAt", notNullValue())
                .body("builtAt", nullValue())
                .body("error", nullValue());
        assertEquals(0, count("transit_trip"), "without a stop there are no trips");
        assertEquals(1, server.requests.size());
        assertTrue(server.requests.get(0).userAgent().matches("gxp-backend/[^ ]+"));
    }

    @Test
    void aSearchResultStoredAsItIsBringsItsDeparturesToTheKiosk() throws IOException {
        search("markt").statusCode(503);
        TransitTables.awaitIdle(loader);
        Map<String, Object> hit = search("Musterdorf, Markt").statusCode(200).extract().path("[0]");

        putStops(hit).statusCode(200);
        TransitTables.awaitIdle(loader);

        showsLine("1")
                .body("timeZone", equalTo("Europe/Berlin"))
                .body("departures[0].destination", equalTo("Musterdorf Bahnhof"))
                .body("departures[0].platform", equalTo("1"))
                .body("departures[0].destinationStation", equalTo("name:Musterdorf Bahnhof"))
                .body("departures[0].stops.name", equalTo(List.of("Müllerstraße", "Musterdorf Bahnhof")));
        admin().when().get(PATH + "/preview").then().statusCode(200).body("departures[0].line", equalTo("1"));
        status().body("builtAt", notNullValue()).body("validUntil", notNullValue());
        given().header("Authorization", "Bearer " + deviceToken).when().get("/api/guest/content")
                .then().statusCode(200)
                .body(GUEST, aMapWithSize(1))
                .body(GUEST + ".stops.name", equalTo(List.of(STOP)));
        assertEquals(1, count("transit_trip"), "only the trips of the stop");
        assertEquals(3, count("transit_stop_time"));
    }

    @Test
    void whatIsStoredGivesTheSameDeparturesAsTheFeed() throws IOException {
        GtfsFixture feed = GtfsFixture.feed()
                .rows("stops.txt", "nowhere,Ohne Lage,,,0,,")
                .table("routes.txt", "route_id,route_short_name,route_long_name,route_type", "r1,1,,3",
                        "r2,,Ringlinie,0")
                .rows("trips.txt", "r2,extra,t2", "r1,gaps,t3")
                .rows("stop_times.txt",
                        "t2,25:00:00,25:00:00,p2,3,0", "t2,,25:05:00,nowhere,4,0", "t2,25:10:00,,end,7,0",
                        "t3,10:00:00,10:00:00,p1,1,0", "t3,10:10:00,10:10:00,end,2,0")
                .rows("calendar.txt", "gaps,0,0,0,0,0,1,1,20260101,20281231")
                .table("calendar_dates.txt", "service_id,date,exception_type",
                        "extra,20261224,1", "gaps,20261226,2", "gaps,20261223,1");
        Path zip = feed.zip(directory);
        Instant built = Instant.parse("2026-12-22T00:00:00Z");
        List<TransitStopDto> stops = List.of(GtfsFixture.stop(STOP, LAT, LON),
                GtfsFixture.stop("Müllerstraße", 49.01, LON));
        StopTimetable read = GtfsFixture.read(zip, stops, built, GtfsZip.Limits.DEFAULT).orElseThrow();

        try (GtfsZip archive = new GtfsZip(zip, GtfsZip.Limits.DEFAULT)) {
            store.switchOver(archive, built, null, null, stops, java.util.Optional.of(read));
        }
        StopTimetable stored = store.timetable(store.state(), stops);

        assertEquals(read.platforms(), stored.platforms());
        assertEquals(read.stops(), stored.stops());
        for (Instant now : List.of(Instant.parse("2026-12-23T06:00:00Z"), Instant.parse("2026-12-26T06:00:00Z"))) {
            assertEquals(Departures.at(read, Map.of(), now), Departures.at(stored, Map.of(), now));
        }
    }

    /** Serves line 1 of today leaving in half an hour, past 24:00 when that is after midnight. */
    private LocalDate leavesInHalfAnHour() throws IOException {
        ZoneId zone = ZoneId.of("Europe/Berlin");
        LocalDate day = LocalDate.now(zone);
        long leaves = Duration.between(day.atTime(12, 0).atZone(zone).minusHours(12).toInstant(), Instant.now())
                .toSeconds() + 1800;
        String time = String.format("%02d:%02d:00", leaves / 3600, leaves / 60 % 60);
        server.serve(GtfsFixture.feed().table("stop_times.txt",
                "trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type",
                "t1," + time + "," + time + ",p1,1,0",
                "t1," + time + "," + time + ",end,2,0"), directory, "\"v1\"");
        return day;
    }

    @Test
    void theKioskShowsWhatRealtimeSaysAboutItsStop() throws IOException {
        LocalDate day = leavesInHalfAnHour();
        loaded();
        byte[] feed = RealtimeFixture.feed(Instant.now(), RealtimeFixture.trip("t1",
                day.format(DateTimeFormatter.BASIC_ISO_DATE), RealtimeFixture.late(1, "p1", 240)));

        try (FakeFeedServer source = new FakeFeedServer(URI.create(realtimeUrl).getPort())) {
            source.handle(exchange -> {
                exchange.sendResponseHeaders(200, feed.length);
                try (var out = exchange.getResponseBody()) {
                    out.write(feed);
                }
            });

            ExtractableResponse<Response> answer = data().statusCode(200)
                    .body("departures[0].realtime", equalTo(true))
                    .body("departures[0].cancelled", equalTo(false))
                    .extract();

            assertEquals(Duration.ofMinutes(4), Duration.between(
                    OffsetDateTime.parse(answer.path("departures[0].scheduled")),
                    OffsetDateTime.parse(answer.path("departures[0].expected"))));
            assertEquals(1, source.requests.size());
        }
    }

    private void chooseWidget() {
        sql("insert into widget_config (sort_index, module_key, widget_key) values (0, 'transit', 'departures')");
    }

    private ValidatableResponse widget() {
        return given().header("Authorization", "Bearer " + deviceToken)
                .when().get("/api/guest/widgets/transit/departures/data")
                .then();
    }

    @Test
    void theWidgetShowsTheFirstStopAndNeverAsksForRealtime() throws IOException {
        // due within minutes: the section would ask for realtime
        leavesInHalfAnHour();
        chooseWidget();
        loaded(stop(STOP, LAT), apart());

        try (FakeFeedServer source = new FakeFeedServer(URI.create(realtimeUrl).getPort())) {
            source.fail(500);

            widget().statusCode(200)
                    .body("stop", equalTo(STOP))
                    .body("loading", equalTo(false))
                    .body("serverTime", notNullValue())
                    .body("timeZone", equalTo("Europe/Berlin"))
                    .body("departures", hasSize(3))
                    .body("departures[0]", aMapWithSize(3))
                    .body("departures[0].line", equalTo("1"))
                    .body("departures[0].destination", equalTo("Musterdorf Bahnhof"))
                    .body("departures[0].scheduled", notNullValue());
            assertTrue(source.requests.isEmpty(), "the widget asked for realtime");

            // the same moment in the section does ask
            data().statusCode(200);
            assertEquals(1, source.requests.size());
        }
    }

    @Test
    void whatRealtimeToldTheSectionDoesNotReachTheWidget() throws IOException {
        LocalDate day = leavesInHalfAnHour();
        chooseWidget();
        loaded();
        byte[] feed = RealtimeFixture.feed(Instant.now(), RealtimeFixture.trip("t1",
                day.format(DateTimeFormatter.BASIC_ISO_DATE), RealtimeFixture.late(1, "p1", 240)));

        try (FakeFeedServer source = new FakeFeedServer(URI.create(realtimeUrl).getPort())) {
            source.handle(exchange -> {
                exchange.sendResponseHeaders(200, feed.length);
                try (var out = exchange.getResponseBody()) {
                    out.write(feed);
                }
            });
            String scheduled = data().statusCode(200).body("departures[0].realtime", equalTo(true))
                    .extract().path("departures[0].scheduled");

            widget().statusCode(200).body("departures[0].scheduled", equalTo(scheduled))
                    .body("departures[0]", aMapWithSize(3));
        }
    }

    @Test
    void theWidgetTellsLoadingFromUnavailable() {
        chooseWidget();
        server.hold();
        putStops(stop(STOP, LAT)).statusCode(200);

        widget().statusCode(200)
                .body("stop", equalTo(STOP))
                .body("loading", equalTo(true))
                .body("departures", nullValue());
        server.fail(500);
        server.release();
        TransitTables.awaitIdle(loader);

        widget().statusCode(200)
                .body("stop", equalTo(STOP))
                .body("loading", equalTo(false))
                .body("departures", nullValue());
    }

    @Test
    void theWidgetIsNotLoadingWhileOnlyAnotherStopIs() {
        chooseWidget();
        loaded();
        server.hold();
        putStops(stop(STOP, LAT), apart()).statusCode(200);

        widget().statusCode(200).body("loading", equalTo(false)).body("departures", hasSize(3));
    }

    @Test
    void theWidgetFollowsTheOrderAndTheRemovalOfTheStops() {
        chooseWidget();
        widget().statusCode(404).body("code", equalTo("widget-data-not-found"));

        loaded(stop(STOP, LAT), apart());
        widget().statusCode(200).body("stop", equalTo(STOP));
        putStops(apart(), stop(STOP, LAT)).statusCode(200);
        widget().statusCode(200).body("stop", equalTo("Anderswo"))
                .body("departures[0].destination", equalTo(STOP));

        put(Map.of("stops", List.of())).statusCode(200);
        widget().statusCode(404);
    }

    @Test
    void viewingTheWidgetCatchesUpAMissedCheck() {
        chooseWidget();
        loaded();
        widget().statusCode(200);
        TransitTables.awaitIdle(loader);
        assertEquals(1, server.requests.size());
        sql("update transit_feed set checked_at = now() - interval '37 hours'");

        widget().statusCode(200).body("loading", equalTo(false)).body("departures", hasSize(3));
        TransitTables.awaitIdle(loader);

        assertEquals(2, server.requests.size());
    }

    @Test
    void theNightlyCheckLoadsOnlyANewerBuild() throws IOException {
        loaded();
        sql("update transit_feed set checked_at = checked_at - interval '1 day'");
        String before = status().extract().path("checkedAt");

        nightly();

        assertEquals("\"v1\"", server.requests.get(1).ifNoneMatch());
        assertEquals(FakeFeedServer.LAST_MODIFIED, server.requests.get(1).ifModifiedSince());
        assertTrue(Instant.parse(status().extract().path("checkedAt")).isAfter(Instant.parse(before)));
        showsLine("1");

        server.serve(line("2"), directory, "\"v2\"");
        nightly();

        showsLine("2");
    }

    @Test
    void withoutAStopTheNightlyCheckAsksNobody() {
        nightly();

        assertTrue(server.requests.isEmpty());
    }

    static Stream<Arguments> unusable() throws IOException {
        Path directory = Files.createTempDirectory("gtfs-unusable");
        directory.toFile().deleteOnExit();
        return Stream.of(
                Arguments.of("server error", null, "download-failed"),
                Arguments.of("not a zip", "no archive".getBytes(), "feed-invalid"),
                Arguments.of("table missing", zipped(line("2").without("trips.txt"), directory), "feed-invalid"),
                Arguments.of("unreadable time",
                        zipped(line("2").rows("stop_times.txt", "t1,soon,soon,end,9,0"), directory), "feed-invalid"),
                Arguments.of("no stops",
                        zipped(line("2").table("stops.txt", "stop_id,stop_name,stop_lat,stop_lon"), directory),
                        "feed-invalid"));
    }

    private static byte[] zipped(GtfsFixture feed, Path directory) throws IOException {
        Path file = feed.zip(directory);
        file.toFile().deleteOnExit();
        return Files.readAllBytes(file);
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("unusable")
    void anUnusableBuildLeavesTheStoredOne(String name, byte[] archive, String error) {
        loaded();
        long stops = count("transit_stop_index");
        if (archive == null) {
            server.fail(500);
        } else {
            server.serve(archive, "\"v2\"");
        }

        LogSweep logs = new LogSweep();
        logs.start();
        try {
            nightly();
        } finally {
            logs.stop();
        }

        status().body("error", equalTo(error));
        // not even a build without any stop empties the search
        assertEquals(stops, count("transit_stop_index"));
        showsLine("1");
        for (LogRecord record : logs.records()) {
            String text = record.getMessage() + Arrays.toString(record.getParameters()) + record.getThrown();
            assertFalse(text.contains("latest.zip"), "no log names the source");
        }
    }

    @Test
    void aBuildThatKnowsNoStopAnyMoreKeepsTheTripsAndUpdatesTheSearch() throws IOException {
        loaded(stop(STOP, LAT), apart());
        GtfsFixture renamed = GtfsFixture.feed().table("stops.txt",
                "stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station",
                "n1,Musterdorf Neuer Markt,49.0,12.0,0,");
        server.serve(renamed, directory, "\"v2\"");

        nightly();

        status().body("error", equalTo("stop-missing"))
                .body("builtAt", notNullValue())
                .body("stopsWithoutData", hasSize(0));
        assertEquals(2, count("transit_trip"));
        search("neuer").statusCode(200).body("$", hasSize(1));
        showsLine("1").body("departures[0].destination", equalTo("Musterdorf Bahnhof"));
        showsLine("1");
        TransitTables.awaitIdle(loader);
        assertEquals(2, server.requests.size(), "viewing does not ask again");

        nightly();
        assertEquals("\"v2\"", server.requests.get(2).ifNoneMatch());
        status().body("error", equalTo("stop-missing"));

        // a failed check in between does not make the stop known again
        server.fail(500);
        nightly();
        status().body("error", equalTo("download-failed"));
        loader.forgetFailure();
        server.serve(renamed, directory, "\"v2\"");
        nightly();
        status().body("error", equalTo("stop-missing"));
    }

    @Test
    void anotherStopIsUnavailableUntilItIsLoadedAlsoWhenChangedDuringALoad() {
        loaded();
        server.hold();

        putStops(stop("Anderswo", 49.5)).statusCode(200);
        unavailable().body("loading", equalTo(true));
        status().body("loading", equalTo(true)).body("builtAt", nullValue());
        // changed again while the load for the second stop is running
        putStops(stop("Müllerstraße", 49.01)).statusCode(200);
        server.release();
        TransitTables.awaitIdle(loader);

        data().statusCode(200)
                .body("asOf", notNullValue())
                .body("departures.size()", greaterThan(0))
                .body("departures[0].stops.name", equalTo(List.of("Musterdorf Bahnhof")));
        // the source is unchanged, the stop is not: no conditional request
        assertTrue(server.requests.stream().allMatch(request -> request.ifNoneMatch() == null));
    }

    @Test
    void removingTheStopDropsItsTripsButNotTheSearch() {
        loaded();

        put(Map.of("region", "Musterdorf")).statusCode(200);
        TransitTables.awaitIdle(loader);

        assertEquals(0, count("transit_trip"));
        assertEquals(0, count("transit_stop_time"));
        assertEquals(0, count("transit_stop"));
        data().statusCode(404).body("code", equalTo("module-data-not-found"));
        status().body("builtAt", nullValue()).body("validUntil", nullValue());
        search("markt").statusCode(200);
        assertEquals(1, server.requests.size());

        // stored again, the trips come back although the source has nothing newer
        loaded();
        showsLine("1");
    }

    /** A run that has asked the source has read the stop it loads. */
    private void awaitRequests(int count) {
        Instant giveUp = Instant.now().plusSeconds(10);
        while (server.requests.size() < count && Instant.now().isBefore(giveUp)) {
            Thread.onSpinWait();
        }
        assertEquals(count, server.requests.size());
    }

    @Test
    void theStopChangedBackDuringALoadIsTheOneLoaded() {
        loaded();
        server.hold();
        putStops(stop("Müllerstraße", 49.01)).statusCode(200);
        awaitRequests(2);

        putStops(stop(STOP, LAT)).statusCode(200);
        server.release();
        TransitTables.awaitIdle(loader);

        status().body("builtAt", notNullValue());
        showsLine("1").body("departures[0].stops.name", equalTo(List.of("Müllerstraße", "Musterdorf Bahnhof")));
    }

    @Test
    void aStopRemovedDuringALoadLeavesNoTrips() {
        loaded();
        server.hold();
        putStops(stop("Müllerstraße", 49.01)).statusCode(200);
        awaitRequests(2);

        put(Map.of("stops", List.of())).statusCode(200);
        server.release();
        TransitTables.awaitIdle(loader);

        assertEquals(0, count("transit_trip"));
        assertEquals(0, count("transit_stop_time"));
    }

    @Test
    void anAddedStopHasNoDataUntilItIsLoadedAlsoOnTheWayOfStoredTrips() {
        loaded();
        server.hold();

        putStops(stop(STOP, LAT), stop("Müllerstraße", 49.01)).statusCode(200);

        status().body("stopsWithoutData", equalTo(List.of("Müllerstraße"))).body("builtAt", notNullValue());
        showsLine("1");
        server.release();
        TransitTables.awaitIdle(loader);
        status().body("stopsWithoutData", hasSize(0));
        assertEquals(2, server.requests.size(), "one reload");
        assertEquals(1, count("transit_trip"), "a trip of two stops is stored once");
    }

    @Test
    void onlyAPickedStopWithoutDataIsLoading() {
        loaded();
        server.hold();
        putStops(stop(STOP, LAT), stop("Müllerstraße", 49.01)).statusCode(200);
        String added = keys().get(1);

        showsLine("1").body("loading", equalTo(false));
        narrowed("stops:" + added).statusCode(200)
                .body("asOf", nullValue())
                .body("loading", equalTo(true));
        narrowed("stops:" + String.join(",", keys())).statusCode(200)
                .body("asOf", notNullValue())
                .body("loading", equalTo(true));

        server.release();
        TransitTables.awaitIdle(loader);
        narrowed("stops:" + added).statusCode(200)
                .body("asOf", notNullValue())
                .body("loading", equalTo(false));
    }

    @Test
    void theNightlyCheckOfACompleteTimetableIsNoLoading() {
        loaded();
        server.hold();
        host.runNightly();
        awaitRequests(2);

        status().body("loading", equalTo(true));
        showsLine("1").body("loading", equalTo(false));
    }

    @Test
    void anotherOrderChangesTheDefaultStopWithoutALoad() {
        loaded(stop(STOP, LAT), apart());
        shownStop(STOP);
        showsLine("1").body("departures[0].destination", equalTo("Musterdorf Bahnhof"));
        assertEquals(2, count("transit_trip"));

        loaded(apart(), stop(STOP, LAT));

        shownStop("Anderswo");
        showsLine("1").body("departures[0].destination", equalTo(STOP));
        assertEquals(1, server.requests.size());
    }

    @Test
    void aRemovedStopsTripsGoWithTheReload() {
        loaded(stop(STOP, LAT), apart());

        loaded(stop(STOP, LAT));

        assertEquals(1, count("transit_trip"));
        assertEquals(3, count("transit_stop_time"));
        assertEquals(2, server.requests.size());
        showsLine("1");
    }

    @Test
    void aStopTheBuildDoesNotKnowHasNoDataWhileTheOthersAreUpdated() throws IOException {
        loaded(stop(STOP, LAT), apart());
        server.serve(line("2").table("stops.txt",
                "stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station,platform_code",
                "st,\"Musterdorf, Markt\",49.0,12.0,1,,",
                "p1,\"Musterdorf, Markt\",49.0001,12.0,0,st,1",
                "mid,Müllerstraße,49.01,12.0,0,,",
                "end,Musterdorf Bahnhof,49.02,12.0,0,,"), directory, "\"v2\"");

        nightly();

        showsLine("2");
        status().body("stopsWithoutData", equalTo(List.of("Anderswo"))).body("error", nullValue());
        assertEquals(1, count("transit_trip"));

        // first now: there is nothing to show for it, and nothing newer to ask for
        putStops(apart(), stop(STOP, LAT)).statusCode(200);
        unavailable().body("stops.lines", equalTo(Arrays.asList(null, List.of("2"))));
        // the other one is still there to be picked
        narrowed("stops:" + keys().get(1)).statusCode(200).body("departures[0].line", equalTo("2"));
        TransitTables.awaitIdle(loader);
        assertEquals(2, server.requests.size());
    }

    @Test
    void aFailedLoadKeepsTheStopsThereWere() {
        loaded();
        server.fail(500);

        loaded(stop(STOP, LAT), apart());

        status().body("error", equalTo("download-failed"))
                .body("stopsWithoutData", equalTo(List.of("Anderswo")));
        assertEquals(1, count("transit_trip"));
        showsLine("1");
    }

    @Test
    void equallyNamedStopsFarApartAreTwo() {
        loaded(stop(STOP, LAT), stop(STOP, 50.0));

        status().body("stopsWithoutData", hasSize(0));
    }

    @Test
    void aSearchAcrossTheWholeCountryShowsTheNearestAndTheBestNamed() {
        loaded();
        // more stations than one statement can take parameters, all better named than the local one
        sql("insert into transit_stop_index (stop_id, name, search, lat, lon, station, parent)"
                + " select 'x' || g, 'Bahnhof ' || g, 'bahnhof ' || g, 52, 13, false, 'px' || g"
                + " from generate_series(1, 70000) g");
        sql("insert into transit_stop_index (stop_id, name, search, lat, lon, station, parent)"
                + " values ('zz', 'Zentraler Omnibus Bahnhof', 'zentraler omnibus bahnhof', 52, 13, false, ''),"
                + " ('exact', 'Bahnhof', 'bahnhof', 52, 13, false, '')");

        search("bahnhof").statusCode(200).body("$", hasSize(10)).body("[0].name", equalTo("Bahnhof"));

        put(Map.of("region", "Musterdorf")).statusCode(200);
        search("bahnhof").statusCode(200).body("$", hasSize(10)).body("[0].name", equalTo("Musterdorf Bahnhof"));

        // one that nobody has stored yet
        put(Map.of("region", "Bahnhof")).statusCode(200);
        searchIn("bahnhof", "Musterdorf").statusCode(200).body("[0].name", equalTo("Musterdorf Bahnhof"));
    }

    @Test
    void aGuestNarrowsTheDeparturesAndNothingElseIsAccepted() {
        loaded();

        data().statusCode(200).body("destinations.names", equalTo(List.of(List.of("Musterdorf Bahnhof"))))
                .body("destinations.lines", equalTo(List.of(List.of("1"))));
        narrowed("to:name:Müllerstraße").statusCode(200).body("departures[0].line", equalTo("1"));
        narrowed("to:elsewhere").statusCode(200)
                .body("departures", hasSize(0))
                .body("destinations", hasSize(1))
                .body("asOf", notNullValue());

        for (String[] refused : new String[][] {
                {"from:tomorrow"}, {"from:2000-01-01T00:00"}, {"lines:1"}, {"to"}, {"to:"},
                {"line:"}, {"line:1", "line:2"},
                {"to:mid", "to:end"}, {"to:" + "x".repeat(300)},
                {"a:1", "b:1", "c:1", "d:1", "e:1"}}) {
            narrowed(refused).statusCode(400).body("code", equalTo("validation-failed"));
        }
    }

    /** The keys of the stored stops, as the kiosk gets them. */
    private List<String> keys() {
        return given().header("Authorization", "Bearer " + deviceToken).when().get("/api/guest/content")
                .then().statusCode(200)
                .extract().path(GUEST + ".stops.key");
    }

    @Test
    void aGuestPicksStopsByTheirKeysAndOthersAreRefusedUnquoted() {
        loaded(stop(STOP, LAT), apart());
        List<String> keys = keys();
        String markt = keys.get(0);
        String apart = keys.get(1);

        data().statusCode(200)
                .body("stops.key", equalTo(keys))
                .body("stops.lines", equalTo(List.of(List.of("1"), List.of("1"))))
                .body("departures.stop.unique()", equalTo(List.of(markt)));
        narrowed("stops:" + apart).statusCode(200)
                .body("departures.stop.unique()", equalTo(List.of(apart)))
                .body("destinations.names", equalTo(List.of(List.of(STOP))));
        narrowed("stops:" + apart + "," + markt, "to:name:Müllerstraße").statusCode(200)
                .body("destinations", hasSize(2))
                .body("departures.stop.unique()", equalTo(List.of(markt)));
        admin().when().get(PATH + "/preview").then().statusCode(200)
                .body("departures.stop.unique()", containsInAnyOrder(markt, apart));

        for (String refused : new String[] { "unknownkey", markt + ",unknownkey", markt + "," + markt,
                markt + ",", "," + markt, markt + " " }) {
            narrowed("stops:" + refused).statusCode(400)
                    .body("code", equalTo("validation-failed"))
                    .body(not(containsString("unknownkey")))
                    .body(not(containsString(markt)));
        }
    }

    @Test
    void aStopWhosePlatformsAllBelongToAnEarlierOneHasNoData() {
        // another name, the same station
        Map<String, Object> platform = stop("Markt Steig B", 49.0002);

        loaded(stop(STOP, LAT), platform);
        status().body("stopsWithoutData", equalTo(List.of("Markt Steig B"))).body("builtAt", notNullValue());

        // the earlier one has the claim, also without a load
        loaded(platform, stop(STOP, LAT));
        status().body("stopsWithoutData", equalTo(List.of(STOP)));
        data().statusCode(200).body("asOf", notNullValue());
        assertEquals(1, server.requests.size());
    }

    @Test
    void aGuestPicksOneLineAndOneThatDoesNotRunThereLeavesNoDepartures() throws IOException {
        server.serve(GtfsFixture.feed()
                .rows("routes.txt", "odd,\"RE 1:a, b+c/ü\",,2")
                .rows("trips.txt", "odd,daily,odd")
                .rows("stop_times.txt", "odd,10:00:00,10:00:00,other,1,0", "odd,10:10:00,10:10:00,end,2,0"),
                directory, "\"v1\"");
        loaded(stop(STOP, LAT), apart());
        String markt = keys().get(0);
        String apart = keys().get(1);
        String line = "RE 1:a, b+c/ü";
        data().body("stops.lines", equalTo(List.of(List.of("1"), List.of("1", line))));

        narrowed("stops:" + markt + "," + apart, "line:" + line, "to:name:Musterdorf Bahnhof",
                "from:" + LocalDate.now(ZoneId.of("Europe/Berlin")).plusDays(1) + "T00:00").statusCode(200)
                .body("departures.line.unique()", equalTo(List.of(line)))
                .body("departures.stop.unique()", equalTo(List.of(apart)));
        // runs elsewhere only, or nowhere
        for (String absent : new String[] { line, "gone" }) {
            narrowed("stops:" + markt, "line:" + absent).statusCode(200)
                    .body("departures", hasSize(0))
                    .body("asOf", notNullValue());
        }
    }

    private ValidatableResponse narrowed(String... filter) {
        return given().header("Authorization", "Bearer " + deviceToken)
                .queryParam("filter", (Object[]) filter)
                .when().get("/api/guest/modules/transit/data")
                .then();
    }

    @Test
    void manyViewersWithinSecondsShareOneAnswer() {
        loaded();
        TransitModuleContentDto content = control.get();

        TransitLiveDto first = (TransitLiveDto) control.liveData(content, Map.of(), null);
        TransitLiveDto second = (TransitLiveDto) control.liveData(content,
                Map.of("to", "nowhere", "line", "9"), null);

        // computed once, whatever each viewer filters by
        assertSame(first.getStops().getFirst().getLines(), second.getStops().getFirst().getLines());
        // the kiosk sets its clock by this: never the time the answer was computed
        assertFalse(second.getServerTime().isBefore(first.getServerTime()));
    }

    @Test
    void viewingCatchesUpAMissedCheck() {
        loaded();
        showsLine("1");
        TransitTables.awaitIdle(loader);
        assertEquals(1, server.requests.size());
        sql("update transit_feed set checked_at = now() - interval '37 hours'");

        showsLine("1");
        TransitTables.awaitIdle(loader);

        assertEquals(2, server.requests.size());
        assertEquals("\"v1\"", server.requests.get(1).ifNoneMatch());
    }

    @Test
    void afterAFailureViewingWaitsButTheOperatorDoesNot() throws IOException {
        server.fail(500);
        loaded();
        status().body("error", equalTo("download-failed"));

        // nothing is running: the screen must not wait
        unavailable().body("loading", equalTo(false));
        unavailable().body("loading", equalTo(false));
        nightly();
        TransitTables.awaitIdle(loader);
        assertEquals(1, server.requests.size());

        server.serve(GtfsFixture.feed(), directory, "\"v1\"");
        search("markt").statusCode(503);
        TransitTables.awaitIdle(loader);

        status().body("error", nullValue());
        showsLine("1");
    }

    static Stream<Arguments> rejected() {
        return Stream.of(
                Arguments.of("long region", Map.of("region", "x".repeat(101))),
                Arguments.of("U+0000 in region", Map.of("region", "a\0b")),
                Arguments.of("missing name", stopWith("name", null)),
                Arguments.of("blank name", stopWith("name", " ")),
                Arguments.of("long name", stopWith("name", "x".repeat(201))),
                Arguments.of("U+0000 in name", stopWith("name", "a\0b")),
                Arguments.of("missing position", stopWith("lat", null)),
                Arguments.of("latitude out of range", stopWith("lat", 90.1)),
                Arguments.of("longitude out of range", stopWith("lon", -180.1)),
                Arguments.of("latitude not a number", stopWith("lat", "NaN")),
                Arguments.of("long area", stopWith("area", "x".repeat(201))),
                Arguments.of("U+0000 in area", stopWith("area", "a\0b")),
                Arguments.of("nine stops", Map.of("stops",
                        IntStream.range(0, 9).mapToObj(i -> stop("Halt " + i, LAT)).toList())),
                Arguments.of("no stop in the list", Map.of("stops", Arrays.asList(stop(STOP, LAT), null))),
                Arguments.of("the same stop twice",
                        Map.of("stops", List.of(stop(STOP, LAT), stop("musterdorf markt", LAT + 0.004)))));
    }

    /** Behind a valid one: every stop is checked. */
    private static Map<String, Object> stopWith(String field, Object value) {
        Map<String, Object> stop = stop("Müllerstraße", 49.01);
        stop.put(field, value);
        return Map.of("stops", List.of(stop(STOP, LAT), stop));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("rejected")
    void invalidSettingsAreRejectedAndNothingChanges(String name, Map<String, Object> body) {
        put(Map.of("region", "Vorher")).statusCode(200);

        put(body).statusCode(400);

        admin().when().get(PATH).then().statusCode(200).body("region", equalTo("Vorher"));
        assertTrue(server.requests.isEmpty());
    }

    @ParameterizedTest
    @MethodSource("badQueries")
    void aQueryOutsideTheBoundsLoadsNothing(String query) {
        search(query).statusCode(400);

        assertTrue(server.requests.isEmpty());
    }

    static Stream<String> badQueries() {
        return Stream.of("a", " a ", "x".repeat(101));
    }

    @Test
    void thereIsNothingToPreviewWithoutAStop() {
        admin().when().get(PATH + "/preview").then().statusCode(404).body("code", equalTo("transit-stop-missing"));
        data().statusCode(404);
        assertTrue(server.requests.isEmpty());
    }

    @Test
    void aDeviceTokenReachesNoneOfTheOperations() {
        RequestSpecification device = given().header("Authorization", "Bearer " + deviceToken)
                .contentType("application/json");
        device.when().get(PATH).then().statusCode(403);
        device.body(Map.of()).when().put(PATH).then().statusCode(403);
        given().header("Authorization", "Bearer " + deviceToken).queryParam("query", "Markt")
                .when().get(PATH + "/stops").then().statusCode(403);
        given().header("Authorization", "Bearer " + deviceToken)
                .when().get(PATH + "/preview").then().statusCode(403);
        given().header("Authorization", "Bearer " + deviceToken)
                .when().get(PATH + "/timetable").then().statusCode(403);
        admin().when().get("/api/guest/modules/transit/data").then().statusCode(403);
        assertTrue(server.requests.isEmpty());
    }
}
