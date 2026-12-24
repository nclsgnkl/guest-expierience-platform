package de.gxp.guest;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertNotEquals;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.MenuFixtures;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.response.ValidatableResponse;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** Which widgets a kiosk gets and whose data it can ask for. */
@QuarkusTest
class GuestWidgetTest {

    private static final Map<String, String> DEPARTURES = Map.of("module", "transit", "widget", "departures");

    @Inject
    EntityManager entityManager;

    private String managerToken;
    private long roomId;
    private int otherRoomId;
    private String device;
    private String otherDevice;

    @BeforeEach
    void seed() {
        managerToken = ManagerFixtures.login();
        MenuFixtures.enableTransit(entityManager);
        roomId = ((Number) entityManager.createNativeQuery("select id from room where code = '1'")
                .getSingleResult()).longValue();
        otherRoomId = given().header("Authorization", "Bearer " + managerToken)
                .contentType("application/json").body(Map.of("code", "widget-b", "displayName", "B"))
                .when().post("/api/manager/rooms")
                .then().statusCode(201).extract().path("id");
        device = DeviceFixtures.seedDevice(entityManager, roomId, "Widget-Kiosk");
        otherDevice = DeviceFixtures.seedDevice(entityManager, otherRoomId, "Widget-Kiosk-B");
        for (long room : new long[] { roomId, otherRoomId }) {
            sql("insert into stay (room_id, display_name, check_in, check_out, status) values (" + room
                    + ", 'Anna', now() - interval '1 hour', now() + interval '1 hour', 'BOOKED')");
        }
    }

    @AfterEach
    void cleanUp() {
        DeviceFixtures.deleteDevice(entityManager, device);
        DeviceFixtures.deleteDevice(entityManager, otherDevice);
        sql("delete from widget_config");
        sql("delete from module_content");
        sql("delete from menu_item_config where room_id is not null");
        sql("delete from stay where room_id in (" + roomId + ", " + otherRoomId + ")");
        sql("delete from room where id = " + otherRoomId);
        MenuFixtures.resetPropertyConfig(entityManager);
    }

    private void sql(String statement) {
        QuarkusTransaction.requiringNew()
                .run(() -> entityManager.createNativeQuery(statement).executeUpdate());
    }

    private void choose(String path, List<?> widgets) {
        given().header("Authorization", "Bearer " + managerToken)
                .contentType("application/json").body(widgets)
                .when().put(path).then().statusCode(200);
    }

    private static ValidatableResponse content(String token) {
        return given().header("Authorization", "Bearer " + token)
                .when().get("/api/guest/content")
                .then().statusCode(200);
    }

    /** The content has the departures as its only widget. */
    private static ValidatableResponse showsDepartures(String token) {
        return content(token).body("home.widgets", hasSize(1))
                .body("home.widgets[0].module", equalTo("transit"))
                .body("home.widgets[0].widget", equalTo("departures"))
                .body("home.widgets[0].title", equalTo(Map.of("de", "Abfahrten", "en", "Departures")))
                .body("home.widgets[0].settingsVersion", notNullValue());
    }

    private static ValidatableResponse data(String token, String widget) {
        return given().header("Authorization", "Bearer " + token)
                .when().get("/api/guest/widgets/" + widget + "/data")
                .then();
    }

    /** Past the manager API. A stop's timetable has no source here, its load fails at once. */
    private void configureTransit(String content) {
        sql("delete from module_content");
        QuarkusTransaction.requiringNew().run(() -> entityManager
                .createNativeQuery("insert into module_content (menu_item_key, schema_version, content)"
                        + " values ('transit', 1, cast(:content as jsonb))")
                .setParameter("content", content)
                .executeUpdate());
    }

    @Test
    void aChosenWidgetIsDeliveredAlsoWithoutReadableContentButHasNoData() {
        choose("/api/manager/widgets", List.of(DEPARTURES));

        showsDepartures(device);
        data(device, "transit/departures").statusCode(404).body("code", equalTo("widget-data-not-found"));
        for (String unusable : new String[] { "{\"stops\": \"unreadable\"}", "{\"stops\": []}" }) {
            configureTransit(unusable);
            showsDepartures(device)
                    .body("menu.items.find { it.key == 'transit' }.module", nullValue());
            data(device, "transit/departures").statusCode(404).body("code", equalTo("widget-data-not-found"));
        }
    }

    @Test
    void aRoomsOwnChoiceReplacesThePropertysAndIsNoOtherRooms() {
        content(device).body("home.widgets", hasSize(0));
        configureTransit("{\"stops\": [{\"name\": \"Markt\", \"lat\": 49, \"lon\": 12}]}");
        choose("/api/manager/rooms/" + otherRoomId + "/widgets", List.of(DEPARTURES));

        showsDepartures(otherDevice);
        data(otherDevice, "transit/departures").statusCode(200).body("stop", equalTo("Markt"));
        content(device).body("home.widgets", hasSize(0));
        data(device, "transit/departures").statusCode(404).body("code", equalTo("widget-data-not-found"));
    }

    @Test
    void whatIsNotShownAnswersTheSame404() {
        configureTransit("{\"stops\": [{\"name\": \"Markt\", \"lat\": 49, \"lon\": 12}]}");
        choose("/api/manager/widgets", List.of(DEPARTURES));
        // past the manager API: a release no longer offers it
        sql("insert into widget_config (sort_index, module_key, widget_key) values (1, 'transit', 'retired')");

        showsDepartures(device);
        String expected = data(device, "transit/retired").statusCode(404).extract().asString();
        for (String widget : List.of("transit/unknown", "info/departures", "spa/departures")) {
            data(device, widget).statusCode(404).body(equalTo(expected));
        }

        sql("insert into menu_item_config (menu_item_key, room_id, enabled) values ('transit', " + roomId
                + ", false)");
        content(device).body("home.widgets", hasSize(0)).body("menu.items.key", not(hasItem("transit")));
        data(device, "transit/departures").statusCode(404).body(equalTo(expected));
    }

    @Test
    void choosingAWidgetChangesTheContentsVersion() {
        String before = content(device).extract().header("ETag");

        choose("/api/manager/widgets", List.of(DEPARTURES));

        String after = given().header("Authorization", "Bearer " + device).header("If-None-Match", before)
                .when().get("/api/guest/content")
                .then().statusCode(200)
                .body("home.widgets", hasSize(1))
                .extract().header("ETag");
        assertNotEquals(before, after);
    }

    @Test
    void onlyADeviceReachesTheData() {
        choose("/api/manager/widgets", List.of(DEPARTURES));

        given().when().get("/api/guest/widgets/transit/departures/data").then().statusCode(401);
        data(managerToken, "transit/departures").statusCode(403);
    }
}
