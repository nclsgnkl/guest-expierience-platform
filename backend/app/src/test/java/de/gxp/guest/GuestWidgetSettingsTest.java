package de.gxp.guest;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.not;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;

import java.io.ByteArrayInputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.LogSweep;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.MenuFixtures;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.RestAssured;
import io.restassured.response.ValidatableResponse;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/**
 * Whose settings a guest reads and writes, and for how long they hold. The
 * departures widget with two stops and no timetable: its lines are unknown.
 */
@QuarkusTest
class GuestWidgetSettingsTest {

    private static final Map<String, Object> DEPARTURES = Map.of("module", "transit", "widget", "departures");
    private static final String SETTINGS = "/api/guest/widgets/transit/departures/settings";
    private static final String SECRET = "Gastwert-Fixture-77";

    @Inject
    EntityManager entityManager;

    private String managerToken;
    private long roomId;
    private int otherRoomId;
    private String device;
    private String secondDevice;
    private String otherDevice;
    private String first;
    private String second;

    @BeforeEach
    void seed() {
        managerToken = ManagerFixtures.login();
        MenuFixtures.enableTransit(entityManager);
        roomId = ((Number) entityManager.createNativeQuery("select id from room where code = '1'")
                .getSingleResult()).longValue();
        otherRoomId = given().header("Authorization", "Bearer " + managerToken)
                .contentType("application/json").body(Map.of("code", "settings-b", "displayName", "B"))
                .when().post("/api/manager/rooms")
                .then().statusCode(201).extract().path("id");
        device = DeviceFixtures.seedDevice(entityManager, roomId, "Settings-Kiosk");
        secondDevice = DeviceFixtures.seedDevice(entityManager, roomId, "Settings-Kiosk-2");
        otherDevice = DeviceFixtures.seedDevice(entityManager, otherRoomId, "Settings-Kiosk-B");
        sql("insert into module_content (menu_item_key, schema_version, content) values ('transit', 1,"
                + " '{\"stops\": [{\"name\": \"Markt\", \"lat\": 49, \"lon\": 12},"
                + " {\"name\": \"Hafen\", \"lat\": 50, \"lon\": 12}]}')");
        choose("/api/manager/widgets", List.of(DEPARTURES));
        stay(roomId);
        List<String> stops = get(device).statusCode(200)
                .body("fields.name", equalTo(List.of("stop", "lines")))
                .extract().path("fields[0].choices.value");
        first = stops.get(0);
        second = stops.get(1);
    }

    @AfterEach
    void cleanUp() {
        for (String token : List.of(device, secondDevice, otherDevice)) {
            DeviceFixtures.deleteDevice(entityManager, token);
        }
        sql("delete from widget_config");
        sql("delete from module_content");
        sql("delete from stay where room_id in (" + roomId + ", " + otherRoomId + ")");
        sql("delete from room where id = " + otherRoomId);
        MenuFixtures.resetPropertyConfig(entityManager);
    }

    private void sql(String statement) {
        QuarkusTransaction.requiringNew()
                .run(() -> entityManager.createNativeQuery(statement).executeUpdate());
    }

    private void stay(long room) {
        sql("insert into stay (room_id, display_name, check_in, check_out, status) values (" + room
                + ", 'Anna', now() - interval '1 hour', now() + interval '1 hour', 'BOOKED')");
    }

    private void choose(String path, List<?> widgets) {
        given().header("Authorization", "Bearer " + managerToken)
                .contentType("application/json").body(widgets)
                .when().put(path).then().statusCode(200);
    }

    private static ValidatableResponse get(String token) {
        return given().header("Authorization", "Bearer " + token).when().get(SETTINGS).then();
    }

    private static ValidatableResponse put(String token, String body) {
        return given().header("Authorization", "Bearer " + token)
                .contentType("application/json").body(body)
                .when().put(SETTINGS).then();
    }

    private static ValidatableResponse putStop(String token, String stop) {
        return putStop(token, stayKey(token), stop);
    }

    private static ValidatableResponse putStop(String token, String stayKey, String stop) {
        return putValues(token, stayKey, "{\"stop\": [\"" + stop + "\"], \"lines\": []}");
    }

    private static ValidatableResponse putValues(String token, String stayKey, String values) {
        return put(token, "{\"stayKey\": \"" + stayKey + "\", \"values\": " + values + "}");
    }

    private static String stayKey(String token) {
        return content(token).extract().path("stayKey");
    }

    private static void applies(String token, String stop) {
        get(token).statusCode(200).body("values", equalTo(Map.of("stop", List.of(stop), "lines", List.of())));
    }

    private static ValidatableResponse content(String token) {
        return given().header("Authorization", "Bearer " + token).when().get("/api/guest/content")
                .then().statusCode(200);
    }

    private static String version(String token) {
        return content(token).extract().path("home.widgets[0].settingsVersion");
    }

    private long rows() {
        return ((Number) entityManager.createNativeQuery("select count(*) from guest_widget_settings")
                .getSingleResult()).longValue();
    }

    @Test
    void whatOneDeviceSetsReachesTheOtherOfTheRoomAndTheLaterOneWins() {
        String etag = content(secondDevice).extract().header("ETag");
        String version = version(secondDevice);
        applies(secondDevice, first);

        putStop(device, second).statusCode(204);

        given().header("Authorization", "Bearer " + secondDevice).header("If-None-Match", etag)
                .when().get("/api/guest/content").then().statusCode(200);
        String changed = version(secondDevice);
        assertNotEquals(version, changed);
        applies(secondDevice, second);
        given().header("Authorization", "Bearer " + secondDevice)
                .when().get("/api/guest/widgets/transit/departures/data")
                .then().statusCode(200).body("stop", equalTo("Hafen")).body("stopKey", equalTo(second));

        putStop(device, second).statusCode(204);
        assertEquals(changed, version(secondDevice), "the same values are no change");
        putStop(secondDevice, first).statusCode(204);
        applies(device, first);
        assertEquals(1, rows());
    }

    @Test
    void devicesWritingAtTheSameTimeAllSucceed() throws Exception {
        try (ExecutorService devices = Executors.newFixedThreadPool(4)) {
            List<Future<Integer>> answers = new ArrayList<>();
            for (int i = 0; i < 12; i++) {
                String token = i % 2 == 0 ? device : secondDevice;
                String stop = i % 2 == 0 ? first : second;
                answers.add(devices.submit(() -> putStop(token, stop).extract().statusCode()));
            }
            for (Future<Integer> answer : answers) {
                assertEquals(204, answer.get());
            }
        }
        assertEquals(1, rows());
    }

    @Test
    void anotherRoomKeepsItsOwn() {
        stay(otherRoomId);
        putStop(device, second).statusCode(204);

        applies(otherDevice, first);
        putStop(otherDevice, first).statusCode(204);
        applies(device, second);
    }

    @Test
    void aNewStayStartsAfreshAndTheOldOnesValuesGoWithIt() {
        putStop(device, second).statusCode(204);
        sql("update stay set check_out = now() - interval '1 second' where room_id = " + roomId);
        get(device).statusCode(409).body("code", equalTo("room-vacant"));
        putStop(device, second).statusCode(409).body("code", equalTo("room-vacant"));

        stay(roomId);

        applies(device, first);
        assertEquals(1, rows());
        sql("delete from stay where room_id = " + roomId);
        assertEquals(0, rows());
    }

    @Test
    void whatTheGuestBeforeSetDoesNotLandInTheNextStay() {
        String before = stayKey(device);
        sql("update stay set check_out = now() - interval '1 second' where room_id = " + roomId);
        stay(roomId);

        putStop(device, before, second).statusCode(409).body("code", equalTo("stay-changed"));

        applies(device, first);
        assertEquals(0, rows());
    }

    @Test
    void theKeyOfAnotherRoomsStayOpensNothing() {
        stay(otherRoomId);

        putStop(device, stayKey(otherDevice), second).statusCode(409).body("code", equalTo("stay-changed"));

        assertEquals(0, rows());
    }

    @Test
    void theValuesMoveWithTheStay() {
        putStop(device, second).statusCode(204);

        sql("update stay set room_id = " + otherRoomId + " where room_id = " + roomId);

        applies(otherDevice, second);
        get(device).statusCode(409);
        stay(roomId);
        applies(device, first);
    }

    @Test
    void theGuestsValuesGoBeforeStartValuesSetLater() {
        String version = version(device);
        choose("/api/manager/widgets", List.of(start(second)));
        applies(device, second);
        assertNotEquals(version, version(device));

        putStop(device, first).statusCode(204);
        choose("/api/manager/rooms/" + roomId + "/widgets", List.of(start(second)));

        applies(device, first);
        // the room's own choice of widgets brings its own start values
        choose("/api/manager/widgets", List.of(start(first)));
        sql("delete from guest_widget_settings");
        applies(device, second);
    }

    private static Map<String, Object> start(String stop) {
        return Map.of("module", "transit", "widget", "departures", "settings", Map.of("stop", List.of(stop)));
    }

    @Test
    void aWidgetThatIsNotShownOrHasNoContentAnswersThe404OfItsData() {
        String expected = given().header("Authorization", "Bearer " + device)
                .when().get("/api/guest/widgets/transit/unknown/data")
                .then().statusCode(404).extract().asString();
        given().header("Authorization", "Bearer " + device)
                .when().get("/api/guest/widgets/transit/unknown/settings")
                .then().statusCode(404).body(equalTo(expected));

        sql("delete from module_content");
        get(device).statusCode(404).body(equalTo(expected));
        putStop(device, first).statusCode(404).body(equalTo(expected));

        choose("/api/manager/widgets", List.of());
        get(device).statusCode(404).body(equalTo(expected));
        putStop(device, first).statusCode(404).body(equalTo(expected));
        assertEquals(0, rows());
    }

    @Test
    void refusedValuesChangeNothingAndAreNeitherQuotedNorLogged() {
        putStop(device, second).statusCode(204);
        String stayKey = stayKey(device);
        LogSweep logs = new LogSweep();
        logs.start();
        try {
            for (String values : List.of(
                    "{\"stop\": [\"" + SECRET + "\"]}",
                    "{\"stop\": [\"" + first + "\"], \"lines\": [\"" + SECRET + "\"]}",
                    "{\"" + SECRET + "\": [\"1\"]}",
                    "{\"stop\": null}",
                    "{\"stop\": [null]}",
                    "{\"stop\": \"" + SECRET + "\"}",
                    "null")) {
                putValues(device, stayKey, values).statusCode(400).body(not(containsString(SECRET)));
            }
            put(device, "{\"stayKey\": \"" + stayKey + "\"}").statusCode(400);
            put(device, "{\"values\": {\"stop\": [\"" + first + "\"]}}").statusCode(400)
                    .body("code", equalTo("validation-failed"));
            put(device, "{\"values\": " + SECRET).statusCode(400).body(not(containsString(SECRET)));
        } finally {
            logs.stop();
        }
        assertFalse(logs.describe().contains(SECRET));
        assertFalse(logs.describe().contains(stayKey));
        applies(device, second);
    }

    @Test
    void anOversizedBodyIsRefusedAlsoWhenItDoesNotSayHowLongItIs() throws Exception {
        String large = "{\"values\": {\"stop\": [\"" + "x".repeat(64 * 1024) + "\"]}}";
        put(device, large).statusCode(413).body("code", equalTo("body-too-large"));

        try (HttpClient client = HttpClient.newHttpClient()) {
            HttpResponse<String> answer = client.send(HttpRequest
                    .newBuilder(URI.create("http://localhost:" + RestAssured.port + SETTINGS))
                    .version(HttpClient.Version.HTTP_1_1)
                    .header("Authorization", "Bearer " + device)
                    .header("Content-Type", "application/json")
                    .PUT(HttpRequest.BodyPublishers.ofInputStream(
                            () -> new ByteArrayInputStream("{\"values\": {}}".getBytes(StandardCharsets.UTF_8))))
                    .build(), HttpResponse.BodyHandlers.ofString());
            assertEquals(413, answer.statusCode());
        }
        applies(device, first);
    }

    @Test
    void onlyADeviceReachesTheSettings() {
        given().when().get(SETTINGS).then().statusCode(401);
        given().contentType("application/json").body("{\"values\": {}}").when().put(SETTINGS).then().statusCode(401);
        get(managerToken).statusCode(403);
        putStop(managerToken, "any", first).statusCode(403);
    }
}
