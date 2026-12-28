package de.gxp.menu;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasSize;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.response.ValidatableResponse;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.MenuFixtures;

/**
 * T-21 — invariant 3's affected-scope matrix under the CEILING
 * resolution (design amendment 2026-08-19): a menu-config change that would
 * strand any resolved scope's cards or widgets is rejected 409 listing EVERY offender
 * (code menu-item-on-home-screen), a property disable over explicit room
 * enables is rejected 409 listing the rooms (menu-item-enabled-by-rooms),
 * and nothing is changed. Every test restores the empty seed state.
 */
@QuarkusTest
class MenuDisableGuardTest {

    @Inject
    EntityManager entityManager;

    /** Replacing the property-scope config deletes the seeded opt-out rows. */
    @AfterEach
    void restoreCatalogueOptOut() {
        MenuFixtures.resetPropertyConfig(entityManager);
    }

    private static String token() {
        return ManagerFixtures.login();
    }

    private static final Map<String, String> CHECK_OUT = Map.of("module", "info", "card", "check-out");
    private static final Map<String, String> GUEST_WIFI = Map.of("module", "wlan", "card", "guest-wifi");
    private static final Map<String, String> DEPARTURES = Map.of("module", "transit", "widget", "departures");

    private static void putPropertyCards(String token, List<?> cards) {
        given().header("Authorization", "Bearer " + token)
                .contentType("application/json").body(cards)
                .when().put("/api/manager/action-cards")
                .then().statusCode(200);
    }

    private static void putPropertyConfig(String token, List<?> entries, int expectedStatus) {
        given().header("Authorization", "Bearer " + token)
                .contentType("application/json").body(entries)
                .when().put("/api/manager/menu-config")
                .then().statusCode(expectedStatus);
    }

    private static int createRoom(String token, String code) {
        return given().header("Authorization", "Bearer " + token)
                .contentType("application/json")
                .body(Map.of("code", code, "displayName", code))
                .when().post("/api/manager/rooms")
                .then().statusCode(201).extract().path("id");
    }

    private static void deleteRoom(String token, int roomId) {
        given().header("Authorization", "Bearer " + token)
                .when().delete("/api/manager/rooms/" + roomId)
                .then().statusCode(204);
    }

    @Test
    void propertyDisableAgainstPropertyCardsIs409ListingTheCards() {
        String token = token();
        try {
            putPropertyCards(token, List.of(CHECK_OUT));
            given().header("Authorization", "Bearer " + token)
                    .contentType("application/json")
                    .body(List.of(Map.of("menuItemKey", "info", "enabled", false)))
                    .when().put("/api/manager/menu-config")
                    .then().statusCode(409)
                    .body("code", equalTo("menu-item-on-home-screen"))
                    .body("details", hasSize(1))
                    .body("details[0].scope", equalTo("property"))
                    .body("details[0].message", org.hamcrest.Matchers.containsString("info/check-out"));
            // Rejected atomically — the scope carries no row for the key the
            // PUT tried to write. (Asserted per key, not as an empty scope:
            // the property scope legitimately holds the seeded
            // opt-out rows. Naming the key under test proves the same atomicity.)
            given().header("Authorization", "Bearer " + token)
                    .when().get("/api/manager/menu-config")
                    .then().statusCode(200)
                    .body("findAll { it.menuItemKey == 'info' }", hasSize(0));
        } finally {
            putPropertyCards(token, List.of());
        }
    }

    @Test
    void propertyDisableBeatsARoomEnableAndStrandsTheRoomsOwnCards() {
        String token = token();
        int roomId = createRoom(token, "T21-ovr");
        try {
            // the room explicitly re-enables info and brings its OWN cards
            given().header("Authorization", "Bearer " + token)
                    .contentType("application/json")
                    .body(List.of(Map.of("menuItemKey", "info", "enabled", true)))
                    .when().put("/api/manager/rooms/" + roomId + "/menu-config")
                    .then().statusCode(200);
            given().header("Authorization", "Bearer " + token)
                    .contentType("application/json")
                    .body(List.of(CHECK_OUT))
                    .when().put("/api/manager/rooms/" + roomId + "/action-cards")
                    .then().statusCode(200);

            // ceiling amendment (2026-08-19): the property is the global
            // ceiling — its disable wins over the room's explicit enable, so
            // the room's own card would be stranded → 409, nothing changed
            given().header("Authorization", "Bearer " + token)
                    .contentType("application/json")
                    .body(List.of(Map.of("menuItemKey", "info", "enabled", false)))
                    .when().put("/api/manager/menu-config")
                    .then().statusCode(409)
                    .body("code", equalTo("menu-item-on-home-screen"))
                    .body("details", hasSize(1))
                    .body("details[0].scope", equalTo("room:" + roomId));
        } finally {
            deleteRoom(token, roomId); // cascades the room's config + cards
        }
    }

    @Test
    void propertyDisableOfARoomEnabledItemIs409ListingTheRooms() {
        String token = token();
        int roomId = createRoom(token, "T21-dep");
        try {
            // explicit room-level enable (redundant today), no cards anywhere
            given().header("Authorization", "Bearer " + token)
                    .contentType("application/json")
                    .body(List.of(Map.of("menuItemKey", "services", "enabled", true)))
                    .when().put("/api/manager/rooms/" + roomId + "/menu-config")
                    .then().statusCode(200);
            // ceiling amendment rule 3: the property disable is blocked while
            // the explicit room enable exists — listing the dependent room
            given().header("Authorization", "Bearer " + token)
                    .contentType("application/json")
                    .body(List.of(Map.of("menuItemKey", "services", "enabled", false)))
                    .when().put("/api/manager/menu-config")
                    .then().statusCode(409)
                    .body("code", equalTo("menu-item-enabled-by-rooms"))
                    .body("details", hasSize(1))
                    .body("details[0].scope", equalTo("room:" + roomId))
                    .body("details[0].reference", equalTo("services"));
            // Rejected atomically — the property scope carries no row for the
            // key the PUT tried to write (per key, not an empty scope: see the
            // note in propertyDisableAgainstPropertyCardsIs409ListingTheCards).
            given().header("Authorization", "Bearer " + token)
                    .when().get("/api/manager/menu-config")
                    .then().statusCode(200)
                    .body("findAll { it.menuItemKey == 'services' }", hasSize(0));
        } finally {
            deleteRoom(token, roomId); // cascades the room's config
        }
    }

    @Test
    void roomDisableAgainstInheritedPropertyCardsIs409NamingTheRoomScope() {
        String token = token();
        int roomId = createRoom(token, "T21-inh");
        try {
            putPropertyCards(token, List.of(CHECK_OUT));
            // the room has NO own cards — it resolves to the property set,
            // so disabling info in the room strands the inherited card
            given().header("Authorization", "Bearer " + token)
                    .contentType("application/json")
                    .body(List.of(Map.of("menuItemKey", "info", "enabled", false)))
                    .when().put("/api/manager/rooms/" + roomId + "/menu-config")
                    .then().statusCode(409)
                    .body("code", equalTo("menu-item-on-home-screen"))
                    .body("details[0].scope", equalTo("room:" + roomId));
        } finally {
            putPropertyCards(token, List.of());
            deleteRoom(token, roomId);
        }
    }

    @Test
    void everyOffendingCardIsListedNotJustTheFirst() {
        String token = token();
        try {
            MenuFixtures.enableWlan(entityManager);
            putPropertyCards(token, List.of(CHECK_OUT, GUEST_WIFI));
            given().header("Authorization", "Bearer " + token)
                    .contentType("application/json")
                    .body(List.of(Map.of("menuItemKey", "info", "enabled", false),
                            Map.of("menuItemKey", "wlan", "enabled", false)))
                    .when().put("/api/manager/menu-config")
                    .then().statusCode(409)
                    .body("code", equalTo("menu-item-on-home-screen"))
                    .body("details.reference", equalTo(List.of("info/check-out", "wlan/guest-wifi")));
        } finally {
            putPropertyCards(token, List.of());
        }
    }

    private static ValidatableResponse put(String token, String path, List<?> body) {
        return given().header("Authorization", "Bearer " + token)
                .contentType("application/json").body(body)
                .when().put(path).then();
    }

    private static final List<?> TRANSIT_OFF = List.of(Map.of("menuItemKey", "transit", "enabled", false));

    @Test
    void aChosenWidgetLocksItsSectionInThePropertyAndInAnInheritingRoom() {
        String token = token();
        int roomId = createRoom(token, "wid-inh");
        MenuFixtures.enableTransit(entityManager);
        try {
            put(token, "/api/manager/widgets", List.of(DEPARTURES)).statusCode(200);

            for (String[] scope : new String[][] {
                    {"/api/manager/menu-config", "property"},
                    {"/api/manager/rooms/" + roomId + "/menu-config", "room:" + roomId}}) {
                put(token, scope[0], TRANSIT_OFF).statusCode(409)
                        .body("code", equalTo("menu-item-on-home-screen"))
                        .body("details", hasSize(1))
                        .body("details[0].scope", equalTo(scope[1]))
                        .body("details[0].reference", equalTo("transit/departures"));
            }

            put(token, "/api/manager/widgets", List.of()).statusCode(200);
            put(token, "/api/manager/menu-config", TRANSIT_OFF).statusCode(200);
        } finally {
            put(token, "/api/manager/widgets", List.of()).statusCode(200);
            deleteRoom(token, roomId);
        }
    }

    @Test
    void aRoomsOwnWidgetLocksThePropertysSectionBesideTheCards() {
        String token = token();
        int roomId = createRoom(token, "wid-own");
        MenuFixtures.enableTransit(entityManager);
        try {
            putPropertyCards(token, List.of(CHECK_OUT));
            put(token, "/api/manager/rooms/" + roomId + "/widgets", List.of(DEPARTURES)).statusCode(200);

            put(token, "/api/manager/menu-config", List.of(Map.of("menuItemKey", "info", "enabled", false),
                    Map.of("menuItemKey", "transit", "enabled", false))).statusCode(409)
                    .body("details.reference", equalTo(List.of("info/check-out", "transit/departures")))
                    .body("details.scope", equalTo(List.of("property", "room:" + roomId)));
        } finally {
            putPropertyCards(token, List.of());
            deleteRoom(token, roomId);
        }
    }

    @Test
    void aPropertyDisableIsCheckedAgainstEveryRoomScope() {
        String token = token();
        int roomId = createRoom(token, "T21-all");
        try {
            // the room's own card leads to info; the room does NOT override its enabled state
            given().header("Authorization", "Bearer " + token)
                    .contentType("application/json")
                    .body(List.of(CHECK_OUT))
                    .when().put("/api/manager/rooms/" + roomId + "/action-cards")
                    .then().statusCode(200);
            // property-level disable of info must be caught in the ROOM scope
            given().header("Authorization", "Bearer " + token)
                    .contentType("application/json")
                    .body(List.of(Map.of("menuItemKey", "info", "enabled", false)))
                    .when().put("/api/manager/menu-config")
                    .then().statusCode(409)
                    .body("code", equalTo("menu-item-on-home-screen"))
                    .body("details[0].scope", equalTo("room:" + roomId));
        } finally {
            deleteRoom(token, roomId);
        }
    }
}
