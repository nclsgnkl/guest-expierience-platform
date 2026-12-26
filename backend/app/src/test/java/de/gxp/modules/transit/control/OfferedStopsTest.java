package de.gxp.modules.transit.control;

import static de.gxp.modules.transit.control.GtfsFixture.LAT;
import static de.gxp.modules.transit.control.GtfsFixture.LON;
import static de.gxp.modules.transit.control.GtfsFixture.STOP;
import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

import java.io.IOException;
import java.net.URI;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;

import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import de.gxp.api.model.TransitModuleContentDto;
import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.MenuFixtures;
import de.gxp.modulespi.OfferedPlace;
import de.gxp.modulespi.OfferedRoute;
import io.quarkus.arc.ClientProxy;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusMock;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import io.restassured.response.ValidatableResponse;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** The stops and the ways of their lines in the surroundings, from the feed to the kiosk. */
@QuarkusTest
@TestProfile(TransitModuleTest.FakeSource.class)
class OfferedStopsTest {

    private static final String KEY = TimetableStore.key(GtfsFixture.stop(STOP, LAT, LON));

    @Inject
    EntityManager entityManager;

    @Inject
    TimetableLoader loader;

    @Inject
    TimetableStore store;

    @ConfigProperty(name = "gxp.transit.static-url")
    String url;

    @TempDir
    Path directory;

    private FakeFeedServer server;
    private String token;
    private String deviceToken;
    private long roomId;
    private long auditMark;

    @BeforeEach
    void seed() throws IOException {
        TransitTables.clear(entityManager);
        loader.forgetFailure();
        server = new FakeFeedServer(URI.create(url).getPort());
        server.serve(GtfsFixture.feed(), directory, "\"v1\"");
        token = ManagerFixtures.login();
        auditMark = number("select coalesce(max(id), 0) from audit_entry");
        roomId = number("select id from room where code = '1'");
        deviceToken = DeviceFixtures.seedDevice(entityManager, roomId, "Surroundings-Kiosk");
        MenuFixtures.enableTransit(entityManager);
        put("surroundings", Map.of("position", Map.of("lat", LAT, "lon", LON), "automaticUpdates", false));
    }

    @AfterEach
    void cleanUp() {
        TransitTables.awaitIdle(loader);
        server.close();
        DeviceFixtures.deleteDevice(entityManager, deviceToken);
        sql("delete from module_content");
        sql("delete from audit_entry where id > " + auditMark);
        sql("delete from menu_item_config where menu_item_key = 'transit'");
        MenuFixtures.restoreCatalogueOptOut(entityManager);
        TransitTables.clear(entityManager);
        loader.forgetFailure();
    }

    private long number(String query) {
        return ((Number) entityManager.createNativeQuery(query).getSingleResult()).longValue();
    }

    private void sql(String statement) {
        QuarkusTransaction.requiringNew().run(() -> entityManager.createNativeQuery(statement).executeUpdate());
    }

    private void put(String module, Map<String, Object> content) {
        given().header("Authorization", "Bearer " + token).contentType("application/json").body(content)
                .when().put("/api/manager/modules/" + module).then().statusCode(200);
    }

    /** Stores the stop of the fixture and one the feed does not know, and waits for the timetable. */
    private void loaded() {
        put("transit", Map.of("stops", List.of(Map.of("name", STOP, "lat", LAT, "lon", LON),
                Map.of("name", "Nirgendwo", "lat", 49.5, "lon", 12.5))));
        TransitTables.awaitIdle(loader);
    }

    private ValidatableResponse data(String... filter) {
        return given().header("Authorization", "Bearer " + deviceToken).queryParam("filter", (Object[]) filter)
                .when().get("/api/guest/modules/surroundings/data").then();
    }

    private ValidatableResponse route(String stop, String line) {
        return data("stop:" + stop, "line:" + line).statusCode(200);
    }

    /** Asks until the lines are there, which the first one that asks does not wait for. */
    private ValidatableResponse known() {
        Instant giveUp = Instant.now().plus(Duration.ofSeconds(30));
        while (data().extract().path("stops[0].lines") == null && Instant.now().isBefore(giveUp)) {
            try {
                Thread.sleep(10);
            } catch (InterruptedException e) {
                throw new IllegalStateException(e);
            }
        }
        return data().statusCode(200).body("stops[0].lines", notNullValue());
    }

    @Test
    void theStoredStopsComeWithTheirLinesAndALineWithItsWay() {
        loaded();

        known().body("stops", hasSize(2))
                .body("stops[0].id", equalTo(KEY))
                .body("stops[0].name", equalTo(STOP))
                .body("stops[0].distance", equalTo(0))
                .body("stops[0].kind", equalTo("bus"))
                .body("stops[0].lines", contains("1"))
                .body("stops[1].name", equalTo("Nirgendwo"))
                .body("stops[1].kind", nullValue())
                .body("stops[1].lines", nullValue())
                .body("places", hasSize(0))
                .body("route", nullValue());
        route(KEY, "1").body("route.points.name", contains(STOP, "Müllerstraße", "Musterdorf Bahnhof"))
                .body("route.points.only", contains("Musterdorf Bahnhof", null, null))
                .body("route.here", equalTo(0))
                .body("route.legs", equalTo(List.of(Map.of("from", 0, "to", 1), Map.of("from", 1, "to", 2))))
                .body("route.ends", contains(0, 2))
                .body("route.varies", equalTo(false))
                .body("stops", hasSize(2));
    }

    @Test
    void ofSeveralModesTheTrainStandsForTheStop() throws IOException {
        server.serve(GtfsFixture.feed().rows("routes.txt", "r2,RB 5,,2", "r3,9,,0")
                .rows("trips.txt", "r2,daily,t2", "r3,daily,t3")
                .rows("stop_times.txt", "t2,08:00:00,08:00:00,p1,1,0", "t2,08:10:00,08:10:00,end,2,0",
                        "t3,08:00:00,08:00:00,p1,1,0", "t3,08:10:00,08:10:00,end,2,0"),
                directory, "\"v2\"");
        loaded();

        known().body("stops[0].kind", equalTo("train")).body("stops[0].lines", contains("1", "9", "RB 5"));
    }

    @Test
    void anUnknownStopOrLineHasNoRoute() {
        loaded();
        known();

        route(KEY, "2").body("route", nullValue()).body("stops", hasSize(2));
        route("0000000000000000", "1").body("route", nullValue());
        data("stop:" + KEY).statusCode(400);
        data("line:1").statusCode(400);
        data("stop:" + KEY, "line:1", "to:x").statusCode(400);
    }

    @Test
    void withoutTheSectionInTheRoomOrAStopThereIsNothing() {
        data().statusCode(200).body("stops", hasSize(0));

        loaded();
        known();
        sql("insert into menu_item_config (menu_item_key, room_id, enabled) values ('transit', " + roomId
                + ", false)");
        route(KEY, "1").body("stops", hasSize(0)).body("route", nullValue());
    }

    @Test
    void aFailingSectionLeavesOnlyItsStopsOut() {
        loaded();
        put("surroundings", Map.of("position", Map.of("lat", LAT, "lon", LON), "automaticUpdates", false, "ownPlaces",
                List.of(Map.of("id", "own/00000000-0000-4000-8000-000000000001", "name", "Mein Ort", "category",
                        "cafes", "lat", LAT, "lon", LON))));
        QuarkusMock.installMockForType(new TransitModuleControl(null, null, null, null, null) {
            @Override
            public List<OfferedPlace> places(TransitModuleContentDto content) {
                throw new IllegalStateException();
            }

            @Override
            public OfferedRoute route(TransitModuleContentDto content, String placeId, String name) {
                throw new IllegalStateException();
            }
        }, TransitModuleControl.class);

        route(KEY, "1").body("stops", hasSize(0)).body("route", nullValue()).body("places", hasSize(1));
    }

    @Test
    void theSurroundingsDoNotWaitForTheTimetableToBeRead() {
        loaded();
        known();
        // another state than the one in memory, as after a restart
        sql("update transit_feed set revision = 'another'");
        // whoever reads the timetable has this lock
        synchronized (ClientProxy.unwrap(store)) {
            data().statusCode(200).body("stops[0].name", equalTo(STOP)).body("stops[0].lines", nullValue());
            route(KEY, "1").body("route", nullValue());
        }

        known();
        route(KEY, "1").body("route", notNullValue());
    }

    @Test
    void theSurroundingsLoadNoTimetable() {
        loaded();
        int requests = server.requests.size();
        TransitTables.clear(entityManager);

        route(KEY, "1").body("stops", hasSize(2)).body("stops[0].lines", nullValue()).body("route", nullValue());
        assertFalse(loader.loading());
        assertEquals(requests, server.requests.size());
    }

    @Test
    void anOldTimetableIsNotShown() {
        loaded();
        known();
        sql("update transit_feed set timetable_built_at = now() - interval '31 days'");

        route(KEY, "1").body("stops[0].name", equalTo(STOP)).body("stops[0].kind", nullValue())
                .body("stops[0].lines", nullValue()).body("route", nullValue());
    }
}
