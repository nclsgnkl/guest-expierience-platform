package de.gxp.menu;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;

import java.util.Collections;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.MenuFixtures;
import de.gxp.infrastructure.testsupport.PreviewFixtures;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.response.ValidatableResponse;
import io.restassured.specification.RequestSpecification;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** A room that differs from the property, what its guests see, and its way back. */
@QuarkusTest
class RoomDeviationTest {

    private static final String PROPERTY = "/api/manager";
    private static final Map<String, String> CHECK_OUT = Map.of("module", "info", "card", "check-out");
    private static final Map<String, String> GUEST_WIFI = Map.of("module", "wlan", "card", "guest-wifi");
    private static final Map<String, String> DEPARTURES = Map.of("module", "transit", "widget", "departures");
    private static final List<?> INFO_OFF = List.of(Map.of("menuItemKey", "info", "enabled", false));

    @Inject
    EntityManager entityManager;

    private String token;
    private int roomId;
    private String room;

    @BeforeEach
    void seed() {
        token = ManagerFixtures.login();
        MenuFixtures.enableWlan(entityManager);
        MenuFixtures.enableTransit(entityManager);
        roomId = manager().body(Map.of("code", "suite", "displayName", "Suite"))
                .when().post("/api/manager/rooms").then().statusCode(201).extract().path("id");
        room = "/api/manager/rooms/" + roomId;
        put(PROPERTY + "/action-cards", List.of(CHECK_OUT)).statusCode(200);
        put(PROPERTY + "/widgets", List.of(DEPARTURES)).statusCode(200);
    }

    @AfterEach
    void cleanUp() {
        manager().when().delete(room).then().statusCode(204);
        put(PROPERTY + "/action-cards", List.of()).statusCode(200);
        put(PROPERTY + "/widgets", List.of()).statusCode(200);
        MenuFixtures.resetPropertyConfig(entityManager);
    }

    private RequestSpecification manager() {
        return given().header("Authorization", "Bearer " + token).contentType("application/json");
    }

    private ValidatableResponse put(String path, Object body) {
        return manager().body(body).when().put(path).then();
    }

    private ValidatableResponse get(String path) {
        return manager().when().get(path).then().statusCode(200);
    }

    private static Map<String, Object> own(List<?> choice) {
        return Collections.singletonMap("own", choice);
    }

    /** What a guest of the room has on the home screen. */
    private ValidatableResponse screen(long id) {
        return PreviewFixtures.content(PreviewFixtures.start(token, id, true)).statusCode(200);
    }

    @Test
    void aRoomCanShowNoneAndTheOtherRoomsKeepWhatThePropertyHas() {
        screen(roomId).body("home.actionCards", hasSize(1)).body("home.widgets", hasSize(1));

        put(room + "/own-cards", own(List.of())).statusCode(200).body("own", hasSize(0));
        put(room + "/own-widgets", own(List.of())).statusCode(200).body("own", hasSize(0));

        screen(roomId).body("home.actionCards", hasSize(0)).body("home.widgets", hasSize(0));
        screen(PreviewFixtures.firstRoom(token))
                .body("home.actionCards", hasSize(1)).body("home.widgets", hasSize(1));
        // a client that only knows the lists finds what it knows, and can still go back
        get(room + "/action-cards").body("$", hasSize(0));
        put(room + "/action-cards", List.of()).statusCode(200);
        screen(roomId).body("home.actionCards", hasSize(1)).body("home.widgets", hasSize(0));
        get(room + "/own-cards").body("own", nullValue());
    }

    @Test
    void anOwnChoiceStaysWhenThePropertyChangesAndTheWayBackFollowsItAgain() {
        put(room + "/own-cards", own(List.of(GUEST_WIFI))).statusCode(200).body("own", equalTo(List.of(GUEST_WIFI)));
        put(room + "/menu-config", List.of(Map.of("menuItemKey", "wlan", "label", Map.of("de", "Netz"))))
                .statusCode(200);

        put(PROPERTY + "/action-cards", List.of()).statusCode(200);
        put(PROPERTY + "/menu-config", List.of(
                Map.of("menuItemKey", "wlan", "sortIndex", 1, "label", Map.of("de", "Internet", "en", "Internet"))))
                .statusCode(200);
        screen(roomId).body("home.actionCards.targetKey", equalTo(List.of("wlan")))
                // a field the room has not set follows the property
                .body("menu.items.find { it.key == 'wlan' }.label", equalTo(Map.of("de", "Netz", "en", "Internet")))
                .body("menu.items.find { it.key == 'wlan' }.sortIndex", equalTo(1));

        put(room + "/own-cards", own(null)).statusCode(200).body("own", nullValue());
        put(room + "/menu-config", List.of()).statusCode(200);
        screen(roomId).body("home.actionCards", hasSize(0))
                .body("menu.items.find { it.key == 'wlan' }.label.de", equalTo("Internet"));
        put(PROPERTY + "/action-cards", List.of(CHECK_OUT)).statusCode(200);
        screen(roomId).body("home.actionCards", hasSize(1));
    }

    @Test
    void aSectionCanBeOffInARoomThatShowsNoneButTheWayBackIsThenRefused() {
        put(room + "/menu-config", INFO_OFF).statusCode(409).body("code", equalTo("menu-item-on-home-screen"));
        put(room + "/own-cards", own(List.of())).statusCode(200);

        put(room + "/menu-config", INFO_OFF).statusCode(200);
        put(PROPERTY + "/action-cards", List.of(CHECK_OUT, GUEST_WIFI)).statusCode(200);
        put(room + "/own-cards", own(null)).statusCode(409)
                .body("code", equalTo("target-disabled"))
                .body("details", hasSize(1))
                .body("details[0].scope", equalTo("room:" + roomId))
                .body("details[0].reference", equalTo("info/check-out"));

        get(room + "/own-cards").body("own", hasSize(0));
        screen(roomId).body("home.actionCards", hasSize(0)).body("menu.items.key", not(hasItem("info")));
    }

    @Test
    void theOverviewHasOnlyRoomsWithSomethingOfTheirOwn() {
        get(PROPERTY + "/room-overrides").body("roomId", not(hasItem(roomId)));

        put(room + "/own-widgets", own(List.of())).statusCode(200);
        put(room + "/menu-config", INFO_OFF).statusCode(409);
        String entry = "find { it.roomId == " + roomId + " }";
        get(PROPERTY + "/room-overrides")
                .body(entry + ".menu", hasSize(0))
                .body(entry + ".cards", nullValue())
                .body(entry + ".widgets", hasSize(0));

        put(room + "/own-widgets", own(null)).statusCode(200);
        get(PROPERTY + "/room-overrides").body("roomId", not(hasItem(roomId)));
    }

    @Test
    void aStaleVersionOverwritesNeitherAChoiceNorNone() {
        String path = room + "/own-cards";
        String follows = get(path).extract().header("ETag");
        String none = put(path, own(List.of())).statusCode(200).extract().header("ETag");
        assertNotEquals(follows, none, "showing none is something else than following the property");
        assertEquals(none, get(path).extract().header("ETag"));

        manager().header("If-Match", follows).body(own(List.of(GUEST_WIFI))).when().put(path)
                .then().statusCode(412).body("code", equalTo("changed-meanwhile"));
        get(path).body("own", hasSize(0));
        manager().header("If-Match", none).body(own(null)).when().put(path).then().statusCode(200);
    }

    @Test
    void whatIsWrongWithAPropertysChoiceIsWrongWithARoomsToo() {
        put(room + "/own-cards", own(List.of(CHECK_OUT, CHECK_OUT))).statusCode(400)
                .body("code", equalTo("duplicate-card"));
        put(room + "/own-widgets", own(List.of(Map.of("module", "info", "widget", "departures")))).statusCode(400)
                .body("code", equalTo("unknown-widget"));
        put(room + "/own-widgets", own(Collections.singletonList(null))).statusCode(400);
        manager().when().get("/api/manager/rooms/999999/own-cards").then().statusCode(404);
        put("/api/manager/rooms/999999/own-widgets", own(null)).statusCode(404);

        get(room + "/own-cards").body("own", nullValue());
        get(room + "/own-widgets").body("own", nullValue());
    }

    @Test
    void aRoomTakesThePropertysStartValuesAlsoWhileTheBoxDoesNotKnowTheChoices() {
        // chosen before the module lost its content
        QuarkusTransaction.requiringNew().run(() -> entityManager.createNativeQuery(
                "update widget_config set settings = cast('{\"stop\":[\"a\"]}' as jsonb) where room_id is null")
                .executeUpdate());
        List<?> widgets = List.of(Map.of("module", "transit", "widget", "departures",
                "settings", Map.of("stop", List.of("a"))));

        put(room + "/own-widgets", own(widgets)).statusCode(200).body("own", equalTo(widgets));
    }
}
