package de.gxp.menu;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.not;
import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.ArrayList;
import java.util.HashMap;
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
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/**
 * What a release that adds a section does to a running property: the five
 * original sections keep positions 0..4, the added {@code wlan} entry follows,
 * and a guest does not see it until the manager says so — V8's explicit
 * property-scope {@code enabled = false} row, because absence of a config row
 * resolves to *enabled*.
 *
 * <p>{@code @BeforeEach} ARRANGES that state rather than assuming it: the
 * shared database is written by other classes whose whole-set config
 * replacements delete the row.
 */
@QuarkusTest
class CatalogueExpansionTest {

    private static final List<String> ORIGINAL_KEYS =
            List.of("home", "info", "surroundings", "smart-home", "services");
    private static final String ADDED_KEY = "wlan";

    @Inject
    EntityManager entityManager;

    private long roomId;
    private String deviceToken;

    @BeforeEach
    void arrangeTheOptOutState() {
        MenuFixtures.restoreCatalogueOptOut(entityManager);
        roomId = ((Number) entityManager
                .createNativeQuery("select id from room where code = '1'")
                .getSingleResult()).longValue();
        deviceToken = DeviceFixtures.seedDevice(entityManager, roomId, "Catalogue-Kiosk");
    }

    @AfterEach
    void cleanUp() {
        DeviceFixtures.deleteDevice(entityManager, deviceToken);
        MenuFixtures.restoreCatalogueOptOut(entityManager);
    }

    // ------------------------------------------------------------ the catalogue

    @Test
    void theAddedEntriesFollowTheFiveOriginalSections() {
        assertEquals(List.of("home", "info", "surroundings", "smart-home", "services", ADDED_KEY, "transit", "weather"),
                catalogueKeys(ManagerFixtures.login()));
    }

    // ------------------------------------------------------------ what a guest sees

    @Test
    void aRoomWithNoConfigRowsStillSeesExactlyTheOriginalFive() {
        session()
                .body("menu.items", hasSize(5))
                .body("menu.items.key", equalTo(ORIGINAL_KEYS));
    }

    @Test
    void enablingTheAddedEntryAtPropertyScopeMakesItTheSixthItem() {
        String token = ManagerFixtures.login();
        try {
            enableAtPropertyScope(token, ADDED_KEY);
            session()
                    .body("menu.items", hasSize(6))
                    .body("menu.items.key[0..4]", equalTo(ORIGINAL_KEYS))
                    // sort index 5 puts it directly after the originals
                    .body("menu.items[5].key", equalTo(ADDED_KEY));
        } finally {
            disableAtPropertyScope(ADDED_KEY);
        }
    }

    // ------------------------------------------------------------ the ceiling

    @Test
    void aRoomScopeEnableOfAPropertyDisabledEntryStaysAbsent() {
        // The API refuses to create this state (ceiling rule 2,
        // `item-disabled-at-property`), so seed the room row directly — the
        // GuestContentTest precedent. Resolution must still ceiling it out:
        // the property is the ceiling and a room cannot rise above it.
        try {
            QuarkusTransaction.requiringNew().run(() -> entityManager
                    .createNativeQuery("insert into menu_item_config (menu_item_key, room_id, enabled)"
                            + " values (:key, :roomId, true)")
                    .setParameter("key", ADDED_KEY)
                    .setParameter("roomId", roomId)
                    .executeUpdate());
            session()
                    .body("menu.items", hasSize(5))
                    .body("menu.items.key", not(org.hamcrest.Matchers.hasItem(ADDED_KEY)));
        } finally {
            QuarkusTransaction.requiringNew().run(() -> entityManager
                    .createNativeQuery("delete from menu_item_config where room_id = :roomId")
                    .setParameter("roomId", roomId)
                    .executeUpdate());
        }
    }

    // ------------------------------------------------------------ whole-set replace

    @Test
    void partialConfigReplaceReEnablesTheAddedEntry() {
        // PINNED, NOT ENDORSED. `PUT /api/manager/menu-config` is a whole-set
        // replace: a client that submits a partial set DELETES the opt-out
        // row, and absence resolves back to *enabled*. The opt-out is durable
        // against an automatic release — its purpose — but not against a
        // careless API consumer. The obligation on a future manager UI is
        // therefore: GET the scope, edit, PUT the whole set back. Making this
        // structurally impossible would mean making `introduced_release`
        // load-bearing.
        String token = ManagerFixtures.login();
        try {
            given().header("Authorization", "Bearer " + token)
                    .contentType("application/json")
                    .body(List.of())
                    .when().put("/api/manager/menu-config")
                    .then().statusCode(200);
            session().body("menu.items", hasSize(8));
        } finally {
            MenuFixtures.restoreCatalogueOptOut(entityManager);
        }
    }

    // ------------------------------------------------------------ helpers

    private io.restassured.response.ValidatableResponse session() {
        return given().header("Authorization", "Bearer " + deviceToken)
                .when().get("/api/guest/content")
                .then().statusCode(200);
    }

    private static List<String> catalogueKeys(String token) {
        return given().header("Authorization", "Bearer " + token)
                .when().get("/api/manager/menu/catalogue")
                .then().statusCode(200)
                .extract().path("key");
    }

    /**
     * Flips one key on at property scope THE WAY A MANAGER CLIENT MUST: read
     * the whole scope, edit one entry, write the whole set back (the whole-set
     * replace pinned by {@link #partialConfigReplaceReEnablesTheFixtures}).
     */
    private static void enableAtPropertyScope(String token, String key) {
        List<Map<String, Object>> current = given().header("Authorization", "Bearer " + token)
                .when().get("/api/manager/menu-config")
                .then().statusCode(200)
                .extract().path("$");
        List<Map<String, Object>> next = new ArrayList<>();
        for (Map<String, Object> entry : current) {
            Map<String, Object> copy = new HashMap<>();
            copy.put("menuItemKey", entry.get("menuItemKey"));
            copy.put("enabled", key.equals(entry.get("menuItemKey")) ? Boolean.TRUE : entry.get("enabled"));
            next.add(copy);
        }
        given().header("Authorization", "Bearer " + token)
                .contentType("application/json")
                .body(next)
                .when().put("/api/manager/menu-config")
                .then().statusCode(200);
    }

    /**
     * Back to the opt-out state. Native SQL rather than another whole-set PUT: the
     * fixture's {@code ON CONFLICT DO NOTHING} cannot flip a row that already
     * exists, so the row this test enabled has to be reset explicitly.
     */
    private void disableAtPropertyScope(String key) {
        QuarkusTransaction.requiringNew().run(() -> entityManager
                .createNativeQuery("update menu_item_config set enabled = false"
                        + " where room_id is null and menu_item_key = :key")
                .setParameter("key", key)
                .executeUpdate());
    }
}
