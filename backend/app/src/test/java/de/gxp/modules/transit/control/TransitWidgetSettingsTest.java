package de.gxp.modules.transit.control;

import static de.gxp.modules.transit.control.GtfsFixture.LAT;
import static de.gxp.modules.transit.control.GtfsFixture.LON;
import static de.gxp.modules.transit.control.GtfsFixture.STOP;
import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.everyItem;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.nullValue;

import java.io.IOException;
import java.net.URI;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import de.gxp.api.model.TransitStopDto;
import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.MenuFixtures;
import de.gxp.modulehost.control.ModuleHostControl;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import io.restassured.response.ValidatableResponse;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** Stop and lines of the departures widget, from the timetable to what it shows. */
@QuarkusTest
@TestProfile(TransitModuleTest.FakeSource.class)
class TransitWidgetSettingsTest {

    private static final String WIDGET = "/api/guest/widgets/transit/departures";
    private static final TransitStopDto MARKT = GtfsFixture.stop(STOP, LAT, LON);
    private static final TransitStopDto MID = GtfsFixture.stop("Müllerstraße", 49.01, LON);
    private static final TransitStopDto APART = GtfsFixture.stop("Anderswo", 49.5, 12.5);

    @Inject
    EntityManager entityManager;

    @Inject
    TimetableLoader loader;

    @Inject
    ModuleHostControl host;

    @ConfigProperty(name = "gxp.transit.static-url")
    String url;

    @TempDir
    Path directory;

    private FakeFeedServer server;
    private String token;
    private String deviceToken;
    private long roomId;

    @BeforeEach
    void seed() throws IOException {
        TransitTables.clear(entityManager);
        loader.forgetFailure();
        server = new FakeFeedServer(URI.create(url).getPort());
        server.serve(feed(true), directory, "\"v1\"");
        token = ManagerFixtures.login();
        MenuFixtures.enableTransit(entityManager);
        roomId = ((Number) entityManager.createNativeQuery("select id from room where code = '1'")
                .getSingleResult()).longValue();
        deviceToken = DeviceFixtures.seedDevice(entityManager, roomId, "Transit-Kiosk");
        sql("insert into stay (room_id, display_name, check_in, check_out, status) values (" + roomId
                + ", 'Anna', now() - interval '1 hour', now() + interval '1 hour', 'BOOKED')");
    }

    @AfterEach
    void cleanUp() {
        server.release();
        TransitTables.awaitIdle(loader);
        server.close();
        DeviceFixtures.deleteDevice(entityManager, deviceToken);
        sql("delete from stay where room_id = " + roomId);
        sql("delete from widget_config");
        sql("delete from module_content");
        MenuFixtures.resetPropertyConfig(entityManager);
        TransitTables.clear(entityManager);
        loader.forgetFailure();
    }

    private void sql(String statement) {
        QuarkusTransaction.requiringNew()
                .run(() -> entityManager.createNativeQuery(statement).executeUpdate());
    }

    /** From Markt over Müllerstraße line 2 several times a day and line 10 once; at Anderswo lines 2 and 7. */
    private static GtfsFixture feed(boolean withLine10) {
        GtfsFixture feed = GtfsFixture.feed()
                .table("routes.txt", "route_id,route_short_name,route_long_name,route_type",
                        "r2,2,,3", "r7,7,,3", "r10,10,,3")
                .table("trips.txt", "route_id,service_id,trip_id", "r2,daily,e2", "r7,daily,e7")
                .table("stop_times.txt", "trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type",
                        "e2,09:00:00,09:00:00,other,1,0", "e2,09:10:00,09:10:00,far,2,0",
                        "e7,10:00:00,10:00:00,other,1,0", "e7,10:10:00,10:10:00,far,2,0");
        for (String hour : List.of("02", "08", "14", "20")) {
            trip(feed, "r2", "m" + hour, hour);
        }
        if (withLine10) {
            trip(feed, "r10", "m10", "11");
        }
        return feed;
    }

    private static void trip(GtfsFixture feed, String route, String trip, String hour) {
        feed.rows("trips.txt", route + ",daily," + trip).rows("stop_times.txt",
                trip + "," + hour + ":00:00," + hour + ":00:00,p1,1,0",
                trip + "," + hour + ":05:00," + hour + ":05:00,mid,2,0",
                trip + "," + hour + ":10:00," + hour + ":10:00,end,3,0");
    }

    private void stops(TransitStopDto... stops) {
        given().header("Authorization", "Bearer " + token).contentType("application/json")
                .body(Map.of("stops", Stream.of(stops)
                        .map(stop -> Map.of("name", stop.getName(), "lat", stop.getLat(), "lon", stop.getLon()))
                        .toList()))
                .when().put("/api/manager/modules/transit").then().statusCode(200);
        TransitTables.awaitIdle(loader);
    }

    private static Map<String, List<String>> values(TransitStopDto stop, String... lines) {
        return Map.of("stop", List.of(TimetableStore.key(stop)), "lines", List.of(lines));
    }

    private ValidatableResponse chooseWidget(Map<String, List<String>> start) {
        return given().header("Authorization", "Bearer " + token).contentType("application/json")
                .body(List.of(Map.of("module", "transit", "widget", "departures", "settings", start)))
                .when().put("/api/manager/widgets").then();
    }

    private ValidatableResponse get(String path) {
        return given().header("Authorization", "Bearer " + deviceToken).when().get(WIDGET + path)
                .then().statusCode(200);
    }

    private ValidatableResponse put(Map<String, List<String>> values) {
        String stayKey = given().header("Authorization", "Bearer " + deviceToken).when().get("/api/guest/content")
                .then().statusCode(200).extract().path("stayKey");
        return given().header("Authorization", "Bearer " + deviceToken).contentType("application/json")
                .body(Map.of("stayKey", stayKey, "values", values)).when().put(WIDGET + "/settings").then();
    }

    /** In the settings and in what the widget shows. */
    private void applies(TransitStopDto stop, String... lines) {
        get("/settings").body("values", equalTo(values(stop, lines)));
        ValidatableResponse data = get("/data")
                .body("stop", equalTo(stop.getName()))
                .body("stopKey", equalTo(TimetableStore.key(stop)))
                .body("departures", hasSize(3));
        if (lines.length > 0) {
            data.body("departures.line", everyItem(equalTo(lines[0])));
        } else {
            data.body("departures.line", hasItem("2"));
        }
    }

    private static Map<String, String> name(String name) {
        return Map.of("de", name, "en", name);
    }

    @Test
    void theFieldsAreTheStoredStopsAndTheirLines() {
        stops(MARKT, APART);
        chooseWidget(Map.of()).statusCode(200);

        String markt = TimetableStore.key(MARKT);
        String apart = TimetableStore.key(APART);
        List<Map<String, Object>> fields = get("/settings")
                .body("fields[0].name", equalTo("stop"))
                .body("fields[0].kind", equalTo("single"))
                .body("fields[0].label", equalTo(Map.of("de", "Haltestelle", "en", "Stop")))
                .body("fields[0].choices.value", contains(markt, apart))
                .body("fields[0].choices.label", contains(name(STOP), name("Anderswo")))
                .body("fields[1].name", equalTo("lines"))
                .body("fields[1].kind", equalTo("multiple"))
                .body("fields[1].hint", equalTo(Map.of("de", "Keine gewählt: alle", "en", "None selected: all")))
                .body("fields[1].dependsOn", equalTo("stop"))
                .body("fields[1].choices.value", contains("2", "7", "10"))
                .body("fields[1].choices.availableFor",
                        contains(List.of(markt, apart), List.of(apart), List.of(markt)))
                .extract().path("fields");
        applies(MARKT);
        // the manager finds the same in the catalogue
        given().header("Authorization", "Bearer " + token).when().get("/api/manager/home-catalogue")
                .then().statusCode(200).body("widgets[0].fields", equalTo(fields));
    }

    @Test
    void linesAreFilteredBeforeTheListIsCut() {
        stops(MARKT, APART);
        chooseWidget(Map.of()).statusCode(200);

        put(values(MARKT, "10")).statusCode(204);
        applies(MARKT, "10");

        put(values(APART, "7")).statusCode(204);
        applies(APART, "7");
    }

    @Test
    void whatTheStopDoesNotHaveIsRefusedForGuestAndManager() {
        stops(MARKT, APART);
        chooseWidget(values(APART, "7")).statusCode(200)
                .body("[0].settings", equalTo(values(APART, "7")));

        for (Map<String, List<String>> refused : List.of(
                values(MARKT, "7"),
                Map.of("lines", List.of("2")),
                // the feed's own id
                Map.of("stop", List.of("p1")))) {
            put(refused).statusCode(400).body("code", equalTo("value-not-offered"));
            chooseWidget(refused).statusCode(400).body("code", equalTo("value-not-offered"));
        }
        applies(APART, "7");
    }

    @Test
    void aLineThatIsGoneCountsAsNotChosenUntilItIsBack() throws IOException {
        stops(MARKT);
        chooseWidget(Map.of()).statusCode(200);
        put(values(MARKT, "10")).statusCode(204);

        newBuild(feed(false), "\"v2\"");
        applies(MARKT);

        newBuild(feed(true), "\"v3\"");
        applies(MARKT, "10");
    }

    @Test
    void theLinesOfAStopWithoutDataCanBeTakenToAnotherOne() throws IOException {
        stops(MARKT, APART);
        chooseWidget(Map.of()).statusCode(200);
        put(values(MARKT, "2")).statusCode(204);

        // the new build does not know Markt
        newBuild(feed(true).table("stops.txt", "stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station",
                "p1,Umbenannt,48.0,11.0,0,", "far,Weit weg,50.0,12.0,0,", "mid,Müllerstraße,49.01,12.0,0,",
                "end,Musterdorf Bahnhof,49.02,12.0,0,", "other,Anderswo,49.5,12.5,0,"), "\"v2\"");
        get("/data").body("stop", equalTo(STOP)).body("departures", nullValue());
        get("/settings").body("fields[1].choices.availableFor", everyItem(equalTo(List.of(TimetableStore.key(APART)))))
                .body("values", equalTo(values(MARKT, "2")));

        put(values(APART, "2")).statusCode(204);
        applies(APART, "2");
    }

    private void newBuild(GtfsFixture feed, String etag) throws IOException {
        server.serve(feed, directory, etag);
        sql("update transit_feed set checked_at = checked_at - interval '1 day'");
        host.runNightly();
        TransitTables.awaitIdle(loader);
    }

    @Test
    void aStopThatIsGoneTakesItsLinesWithIt() {
        stops(MARKT, MID, APART);
        chooseWidget(values(APART, "7")).statusCode(200);
        applies(APART, "7");
        put(values(MID, "10")).statusCode(204);
        applies(MID, "10");

        // the guest's: the start values count, both of them
        stops(MARKT, APART);
        applies(APART, "7");

        // both: the first one, although it has the guest's line 10 as well
        stops(MARKT);
        applies(MARKT);

        // nothing was deleted
        stops(MARKT, MID);
        applies(MID, "10");
    }

    @Test
    void theManagerKeepsStartValuesThatAreNotOfferedAnyMore() {
        stops(MARKT, APART);
        chooseWidget(values(APART, "7")).statusCode(200);
        stops(MARKT);

        // as for a change of something else on the home screen
        chooseWidget(values(APART, "7")).statusCode(200)
                .body("[0].settings", equalTo(values(APART, "7")));
        // choosing it anew is refused
        chooseWidget(values(APART)).statusCode(400).body("code", equalTo("value-not-offered"));
    }

    @Test
    void ofASingleStopTheLinesCanBeSet() {
        stops(MARKT);
        chooseWidget(Map.of()).statusCode(200);

        get("/settings").body("fields[0].choices", hasSize(1)).body("fields[1].choices.value", contains("2", "10"));
        put(values(MARKT, "10")).statusCode(204);
        applies(MARKT, "10");

        // a stop added in front does not move the guest elsewhere
        stops(APART, MARKT);
        applies(MARKT, "10");
    }

    @Test
    void theLinesAreUnknownWithoutDataButNoneWhereNothingLeaves() {
        TransitStopDto end = GtfsFixture.stop("Musterdorf Bahnhof", 49.02, LON);
        stops(GtfsFixture.stop("Verschwunden", LAT, LON));
        chooseWidget(Map.of()).statusCode(200);
        get("/settings").body("fields[1].name", equalTo("lines")).body("fields[1].choices", nullValue());

        stops(end);
        get("/settings").body("fields[1].choices", hasSize(0));
    }
}
