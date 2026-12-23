package de.gxp.modules.transit;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.aMapWithSize;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.URI;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.MenuFixtures;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;
import io.restassured.response.ValidatableResponse;
import io.restassured.specification.RequestSpecification;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** The departure settings, from the manager API to the kiosk, with a contact configured. */
@QuarkusTest
@TestProfile(TransitModuleTest.FakeService.class)
class TransitModuleTest {

    public static class FakeService implements QuarkusTestProfile {
        @Override
        public Map<String, String> getConfigOverrides() {
            try (ServerSocket free = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
                return Map.of("gxp.transit.base-url", "http://127.0.0.1:" + free.getLocalPort(),
                        "gxp.transit.contact", "contact-fixture");
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
        }
    }

    private static final String PATH = "/api/manager/modules/transit";
    private static final String GUEST = "menu.items.find { it.key == 'transit' }.module";

    @Inject
    EntityManager entityManager;

    @ConfigProperty(name = "gxp.transit.base-url")
    String baseUrl;

    private FakeTimetableService service;
    private String token;
    private String deviceToken;
    private long auditMark;
    private long roomId;

    @BeforeEach
    void seed() throws IOException {
        service = new FakeTimetableService(URI.create(baseUrl).getPort());
        token = ManagerFixtures.login();
        auditMark = ((Number) entityManager.createNativeQuery("select coalesce(max(id), 0) from audit_entry")
                .getSingleResult()).longValue();
        roomId = ((Number) entityManager.createNativeQuery("select id from room where code = '1'")
                .getSingleResult()).longValue();
        deviceToken = DeviceFixtures.seedDevice(entityManager, roomId, "Transit-Kiosk");
        // the section ships disabled
        QuarkusTransaction.requiringNew().run(() -> entityManager
                .createNativeQuery("update menu_item_config set enabled = true"
                        + " where room_id is null and menu_item_key = 'transit'")
                .executeUpdate());
    }

    @AfterEach
    void cleanUp() {
        service.close();
        DeviceFixtures.deleteDevice(entityManager, deviceToken);
        QuarkusTransaction.requiringNew().run(() -> {
            entityManager.createNativeQuery("delete from module_content").executeUpdate();
            entityManager.createNativeQuery("delete from audit_entry where id > :mark")
                    .setParameter("mark", auditMark).executeUpdate();
            entityManager.createNativeQuery("delete from menu_item_config where menu_item_key = 'transit'")
                    .executeUpdate();
        });
        MenuFixtures.restoreCatalogueOptOut(entityManager);
    }

    private RequestSpecification admin() {
        return given().header("Authorization", "Bearer " + token).contentType("application/json");
    }

    private static Map<String, Object> stop(String id) {
        return new HashMap<>(Map.of("id", id, "name", "Pentling Ortsmitte", "lat", 48.983227, "lon", 12.058329,
                "area", "Pentling", "modes", List.of("BUS")));
    }

    private static Map<String, Object> stopWith(String field, Object value) {
        Map<String, Object> stop = stop("s");
        stop.put(field, value);
        return Map.of("stop", stop);
    }

    private ValidatableResponse put(Map<String, Object> body) {
        return admin().body(body).when().put(PATH).then();
    }

    private ValidatableResponse guest() {
        return given().header("Authorization", "Bearer " + deviceToken)
                .when().get("/api/guest/content")
                .then().statusCode(200);
    }

    @Test
    void theStopIsStoredAsSearchedAndOnlyItsNameReachesTheKiosk() {
        admin().when().get(PATH).then().statusCode(200).body("region", nullValue()).body("stop", nullValue());
        guest().body(GUEST, nullValue());

        put(Map.of("region", "Pentling", "stop", stop("s"))).statusCode(200);

        admin().when().get(PATH).then().statusCode(200)
                .body("region", equalTo("Pentling"))
                .body("stop.id", equalTo("s"))
                .body("stop.lat", equalTo(48.983227f))
                .body("stop.area", equalTo("Pentling"))
                .body("stop.modes", equalTo(List.of("BUS")));
        guest().body(GUEST, aMapWithSize(1)).body(GUEST + ".stopName", equalTo("Pentling Ortsmitte"));

        put(Map.of("region", " ")).statusCode(200).body("region", nullValue());
        guest().body(GUEST, nullValue());
        assertEquals(List.of(), service.requests, "saving and showing the menu ask nobody");
    }

    @Test
    void theSearchPrefersTheStoredRegion() {
        service.answerSearchAndDepartures("{}");
        put(Map.of("region", "Pentling")).statusCode(200);

        admin().queryParam("query", " Ortsmitte ").when().get(PATH + "/stops").then().statusCode(200)
                .body("$", hasSize(1))
                .body("[0].name", equalTo("Pentling Ortsmitte"))
                .body("[0].area", equalTo("Pentling, Landkreis Regensburg"));

        assertEquals("Pentling", service.requests.get(0).parameters().get("text"));
        assertEquals("48.99,12.05", service.requests.get(1).parameters().get("place"));
        assertEquals("Ortsmitte", service.requests.get(1).parameters().get("text"));
    }

    @Test
    void aSearchResultCanBeSavedAsItIs() {
        service.answerSearchAndDepartures("{}");
        Map<String, Object> hit = admin().queryParam("query", "Ortsmitte").when().get(PATH + "/stops")
                .then().statusCode(200).extract().path("[0]");

        put(Map.of("stop", hit)).statusCode(200);

        assertEquals(1, service.requests.size(), "without a region there is one request");
    }

    @Test
    void anUnansweredSearchIsA503() {
        admin().queryParam("query", "Ortsmitte").when().get(PATH + "/stops")
                .then().statusCode(503).body("code", equalTo("transit-unavailable"));
    }

    @Test
    void thePreviewShowsTheStoredStopsDepartures() {
        admin().when().get(PATH + "/preview").then().statusCode(404).body("code", equalTo("transit-stop-missing"));
        String departure = Instant.now().plus(1, ChronoUnit.HOURS).truncatedTo(ChronoUnit.SECONDS).toString();
        service.answerSearchAndDepartures("""
                {"stopTimes": [{"tripId": "t", "displayName": "17", "mode": "BUS", "headsign": "Regensburg",
                                "place": {"departure": "%s", "tz": "Europe/Berlin"}}]}""".formatted(departure));
        put(Map.of("stop", stop("preview-stop"))).statusCode(200);

        admin().when().get(PATH + "/preview").then().statusCode(200)
                .body("serverTime", notNullValue())
                .body("asOf", notNullValue())
                .body("timeZone", equalTo("Europe/Berlin"))
                .body("departures", hasSize(1))
                .body("departures[0].scheduled", equalTo(departure))
                .body("departures[0].expected", equalTo(departure))
                .body("departures[0].cancelled", equalTo(false));
    }

    private ValidatableResponse data(String key) {
        return given().header("Authorization", "Bearer " + deviceToken)
                .when().get("/api/guest/modules/" + key + "/data")
                .then();
    }

    private void sql(String statement) {
        QuarkusTransaction.requiringNew()
                .run(() -> entityManager.createNativeQuery(statement).executeUpdate());
    }

    @Test
    void kiosksGetTheDeparturesAndTogetherAskOnce() {
        String departure = Instant.now().plus(1, ChronoUnit.HOURS).truncatedTo(ChronoUnit.SECONDS).toString();
        service.answerSearchAndDepartures("""
                {"stopTimes": [{"tripId": "t", "displayName": "17", "mode": "BUS", "headsign": "Regensburg",
                                "place": {"departure": "%s", "tz": "Europe/Berlin"}}]}""".formatted(departure));
        put(Map.of("stop", stop("kiosk-stop"))).statusCode(200);

        IntStream.range(0, 20).parallel().forEach(call -> data("transit").statusCode(200));

        given().header("Authorization", "Bearer " + deviceToken).queryParam("stopId", "somewhere-else")
                .when().get("/api/guest/modules/transit/data")
                .then().statusCode(200)
                .body("serverTime", notNullValue())
                .body("asOf", notNullValue())
                .body("timeZone", equalTo("Europe/Berlin"))
                .body("departures", hasSize(1))
                .body("departures[0].line", equalTo("17"))
                .body("departures[0].expected", equalTo(departure));
        assertEquals(List.of("kiosk-stop"),
                service.requests.stream().map(request -> request.parameters().get("stopId")).toList());
    }

    @Test
    void thereIsNoDataForASectionTheRoomCannotShow() {
        data("transit").statusCode(404).body("code", equalTo("module-data-not-found"));
        put(Map.of("region", "Pentling")).statusCode(200);
        data("transit").statusCode(404);
        put(Map.of("stop", stop("hidden-stop"))).statusCode(200);

        // no such section, and a section without live data
        data("nope").statusCode(404).body("code", equalTo("module-data-not-found"));
        data("info").statusCode(404).body("code", equalTo("module-data-not-found"));

        sql("update module_content set schema_version = 99 where menu_item_key = 'transit'");
        data("transit").statusCode(404);
        sql("update module_content set schema_version = 1 where menu_item_key = 'transit'");

        sql("insert into menu_item_config (menu_item_key, room_id, enabled) values ('transit', " + roomId
                + ", false)");
        data("transit").statusCode(404);

        sql("delete from menu_item_config where menu_item_key = 'transit' and room_id is not null");
        sql("update menu_item_config set enabled = false where menu_item_key = 'transit'");
        data("transit").statusCode(404);

        assertEquals(List.of(), service.requests);
    }

    static Stream<Arguments> rejected() {
        return Stream.of(
                Arguments.of("long region", Map.of("region", "x".repeat(101))),
                Arguments.of("U+0000 in region", Map.of("region", "a\0b")),
                Arguments.of("empty id", stopWith("id", "")),
                Arguments.of("blank id", stopWith("id", " ")),
                Arguments.of("long id", stopWith("id", "x".repeat(257))),
                Arguments.of("missing name", stopWith("name", null)),
                Arguments.of("long name", stopWith("name", "x".repeat(201))),
                Arguments.of("U+0000 in name", stopWith("name", "a\0b")),
                Arguments.of("missing position", stopWith("lat", null)),
                Arguments.of("latitude out of range", stopWith("lat", 90.1)),
                Arguments.of("longitude out of range", stopWith("lon", -180.1)),
                Arguments.of("latitude not a number", stopWith("lat", "NaN")),
                Arguments.of("long area", stopWith("area", "x".repeat(201))),
                Arguments.of("long mode", stopWith("modes", List.of("x".repeat(41)))),
                Arguments.of("null mode", stopWith("modes", java.util.Collections.singletonList(null))));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("rejected")
    void invalidSettingsAreRejectedAndNothingChanges(String name, Map<String, Object> body) {
        put(Map.of("region", "Vorher")).statusCode(200);

        put(body).statusCode(400);

        admin().when().get(PATH).then().statusCode(200).body("region", equalTo("Vorher"));
    }

    @ParameterizedTest
    @MethodSource("badQueries")
    void aQueryOutsideTheBoundsAsksNobody(String query) {
        admin().queryParam("query", query).when().get(PATH + "/stops").then().statusCode(400);

        assertEquals(List.of(), service.requests);
    }

    static Stream<String> badQueries() {
        return Stream.of("a", " a ", "x".repeat(101));
    }

    @Test
    void aDeviceTokenReachesNoneOfTheOperations() {
        RequestSpecification device = given().header("Authorization", "Bearer " + deviceToken)
                .contentType("application/json");
        device.when().get(PATH).then().statusCode(403);
        device.body(Map.of()).when().put(PATH).then().statusCode(403);
        given().header("Authorization", "Bearer " + deviceToken).queryParam("query", "Ortsmitte")
                .when().get(PATH + "/stops").then().statusCode(403);
        given().header("Authorization", "Bearer " + deviceToken)
                .when().get(PATH + "/preview").then().statusCode(403);
        assertEquals(List.of(), service.requests);
    }

    @Test
    void aManagerTokenGetsNoGuestData() {
        put(Map.of("stop", stop("manager-stop"))).statusCode(200);

        admin().when().get("/api/guest/modules/transit/data").then().statusCode(403);

        assertEquals(List.of(), service.requests);
    }
}
