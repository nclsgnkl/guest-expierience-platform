package de.gxp.menu;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import de.gxp.api.model.GuestMenuItem;
import de.gxp.menu.control.MenuControl;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.specification.RequestSpecification;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.MenuFixtures;

/**
 * T-19: the seeded catalogue equals the
 * five frontend tuples verbatim, config roundtrips per scope with per-field
 * inheritance under the CEILING rule (design amendment 2026-08-19: a room can
 * only offer what the property offers), and the NULL-scope uniqueness holds
 * in the DB.
 *
 */
@QuarkusTest
class MenuCatalogueAndConfigTest {

    @Inject
    EntityManager entityManager;

    @Inject
    MenuControl menuControl;

    private static String token() {
        return ManagerFixtures.login();
    }

    /**
     * Every test here replaces the property-scope config, which deletes the
     * seeded opt-out rows. Restore them so the shared database is handed on in the
     * state the migrations left it.
     */
    @AfterEach
    void restoreCatalogueOptOut() {
        MenuFixtures.restoreCatalogueOptOut(entityManager);
    }

    @Test
    void catalogueListsTheFiveOriginalSectionsFirst() {
        given().header("Authorization", "Bearer " + token())
                .when().get("/api/manager/menu/catalogue")
                .then().statusCode(200)
                .body("$", hasSize(8))
                .body("[0].key", equalTo("home"))
                .body("[0].route", equalTo(""))
                .body("[0].defaultIcon", equalTo("phosphorHouse"))
                .body("[0].defaultSortIndex", equalTo(0))
                .body("[0].label.de", equalTo("Home"))
                .body("[0].label.en", equalTo("Home"))
                .body("[1].key", equalTo("info"))
                .body("[1].route", equalTo("/info"))
                .body("[1].defaultIcon", equalTo("phosphorInfo"))
                .body("[1].label.de", equalTo("Info"))
                .body("[2].key", equalTo("surroundings"))
                .body("[2].route", equalTo("/surroundings"))
                .body("[2].defaultIcon", equalTo("phosphorMapPin"))
                .body("[2].label.de", equalTo("Umgebung"))
                .body("[2].label.en", equalTo("Nearby"))
                .body("[3].key", equalTo("smart-home"))
                .body("[3].route", equalTo("/smart-home"))
                .body("[3].defaultIcon", equalTo("phosphorLightbulbFilament"))
                .body("[3].label.en", equalTo("Smart Home"))
                .body("[4].key", equalTo("services"))
                .body("[4].route", equalTo("/services"))
                .body("[4].defaultIcon", equalTo("phosphorShoppingBag"))
                .body("[4].label.de", equalTo("Services"))
                // the structurally fixed settings entry is app chrome, not catalogue
                .body("findAll { it.key == 'einstellungen' }", hasSize(0));
    }

    @Test
    void theCatalogueSaysWhatGuestsFindInASectionAndWhatLeadsThere() {
        String token = token();
        RequestSpecification manager = given().header("Authorization", "Bearer " + token)
                .contentType("application/json");
        int room = given().spec(manager).body(Map.of("code", "use", "displayName", "Suite"))
                .when().post("/api/manager/rooms").then().statusCode(201).extract().path("id");
        List<Map<String, String>> checkOut = List.of(Map.of("module", "info", "card", "check-out"));
        Map<String, Object> topics = Map.of("topics", List.of(Map.of(
                "id", "muell", "title", Map.of("de", "Müll", "en", "Waste"),
                "lede", Map.of("de", "Im Hof", "en", "In the yard"), "rows", List.of(), "links", List.of())));
        String info = "find { it.key == 'info' }";
        try {
            given().spec(manager).when().get("/api/manager/menu/catalogue").then().statusCode(200)
                    .body("findAll { it.mandatory }.key", equalTo(List.of("home")))
                    .body("find { it.key == 'home' }.content", equalTo("present"))
                    .body("find { it.key == 'services' }.content", equalTo("placeholder"))
                    .body(info + ".content", equalTo("missing"))
                    .body(info + ".usedBy", hasSize(0));

            given().spec(manager).body(topics).when().put("/api/manager/modules/info").then().statusCode(200);
            given().spec(manager).body(checkOut).when().put("/api/manager/action-cards").then().statusCode(200);
            given().spec(manager).body(checkOut).when().put("/api/manager/rooms/" + room + "/action-cards")
                    .then().statusCode(200);

            given().spec(manager).when().get("/api/manager/menu/catalogue").then().statusCode(200)
                    .body(info + ".content", equalTo("present"))
                    .body(info + ".usedBy.kind", equalTo(List.of("card", "card")))
                    .body(info + ".usedBy.name", equalTo(List.of("check-out", "check-out")))
                    .body(info + ".usedBy[0].roomId", nullValue())
                    .body(info + ".usedBy[1].roomId", equalTo(room));
        } finally {
            given().spec(manager).when().delete("/api/manager/rooms/" + room).then().statusCode(204);
            given().spec(manager).body(List.of()).when().put("/api/manager/action-cards").then().statusCode(200);
            QuarkusTransaction.requiringNew().run(() -> entityManager
                    .createNativeQuery("delete from module_content where menu_item_key = 'info'").executeUpdate());
        }
    }

    @Test
    void propertyScopeOverrideRoundtrip() {
        String token = token();
        try {
            given().header("Authorization", "Bearer " + token)
                    .contentType("application/json")
                    .body(List.of(Map.of("menuItemKey", "surroundings", "enabled", true, "sortIndex", 1,
                            "iconOverride", "phosphorTree", "label", Map.of("de", "Draußen", "en", "Outside"))))
                    .when().put("/api/manager/menu-config")
                    .then().statusCode(200)
                    .body("[0].menuItemKey", equalTo("surroundings"));
            given().header("Authorization", "Bearer " + token)
                    .when().get("/api/manager/menu-config")
                    .then().statusCode(200)
                    .body("$", hasSize(1))
                    .body("[0].sortIndex", equalTo(1))
                    .body("[0].iconOverride", equalTo("phosphorTree"))
                    .body("[0].label.de", equalTo("Draußen"))
                    .body("[0].label.en", equalTo("Outside"));
        } finally {
            given().header("Authorization", "Bearer " + token)
                    .contentType("application/json").body(List.of())
                    .when().put("/api/manager/menu-config")
                    .then().statusCode(200);
        }
    }

    @Test
    void labelOnlyRoomRowLeavesEnabledAndSortInherited() {
        String token = token();
        int roomId = given().header("Authorization", "Bearer " + token)
                .contentType("application/json")
                .body(Map.of("code", "T19-inh", "displayName", "Vererbung"))
                .when().post("/api/manager/rooms")
                .then().statusCode(201).extract().path("id");
        try {
            given().header("Authorization", "Bearer " + token)
                    .contentType("application/json")
                    .body(List.of(Map.of("menuItemKey", "info", "label", Map.of("de", "Hausinfo"))))
                    .when().put("/api/manager/rooms/" + roomId + "/menu-config")
                    .then().statusCode(200);
            // per-field semantics: only the label is overridden, the rest stays
            // null in the row and resolves property → catalogue default
            given().header("Authorization", "Bearer " + token)
                    .when().get("/api/manager/rooms/" + roomId + "/menu-config")
                    .then().statusCode(200)
                    .body("$", hasSize(1))
                    .body("[0].menuItemKey", equalTo("info"))
                    .body("[0].label.de", equalTo("Hausinfo"))
                    .body("[0].enabled", nullValue())
                    .body("[0].sortIndex", nullValue())
                    .body("[0].iconOverride", nullValue());
        } finally {
            given().header("Authorization", "Bearer " + token)
                    .when().delete("/api/manager/rooms/" + roomId)
                    .then().statusCode(204);
        }
    }

    @Test
    void unknownCatalogueKeyIs400() {
        given().header("Authorization", "Bearer " + token())
                .contentType("application/json")
                .body(List.of(Map.of("menuItemKey", "spa", "enabled", true)))
                .when().put("/api/manager/menu-config")
                .then().statusCode(400)
                .body("code", equalTo("unknown-menu-item"));
    }

    @Test
    void aNameInOneLanguageOnlyLeavesTheOtherAsInTheCatalogue() {
        try {
            for (String empty : List.of("", " ")) {
                given().header("Authorization", "Bearer " + token())
                        .contentType("application/json")
                        .body(List.of(Map.of("menuItemKey", "surroundings",
                                "label", Map.of("de", empty, "en", "Nearby"))))
                        .when().put("/api/manager/menu-config")
                        .then().statusCode(200)
                        .body("[0].label", equalTo(Map.of("en", "Nearby")));
            }
            long room = ((Number) entityManager.createNativeQuery("select id from room where code = '1'")
                    .getSingleResult()).longValue();
            GuestMenuItem item = menuControl.guestResolvedMenu(room, List.of("de", "en")).stream()
                    .filter(resolved -> resolved.getKey().equals("surroundings")).findFirst().orElseThrow();
            assertEquals(Map.of("de", "Umgebung", "en", "Nearby"), item.getLabel());
        } finally {
            MenuFixtures.resetPropertyConfig(entityManager);
        }
    }

    @Test
    void duplicateEntryForOneKeyIs400() {
        given().header("Authorization", "Bearer " + token())
                .contentType("application/json")
                .body(List.of(Map.of("menuItemKey", "info", "enabled", true),
                        Map.of("menuItemKey", "info", "enabled", false)))
                .when().put("/api/manager/menu-config")
                .then().statusCode(400)
                .body("code", equalTo("duplicate-menu-item"));
    }

    @Test
    void roomEnableOfAPropertyDisabledItemIs409NamingTheItem() {
        String token = token();
        int roomId = given().header("Authorization", "Bearer " + token)
                .contentType("application/json")
                .body(Map.of("code", "T19-ceil", "displayName", "Ceiling"))
                .when().post("/api/manager/rooms")
                .then().statusCode(201).extract().path("id");
        try {
            given().header("Authorization", "Bearer " + token)
                    .contentType("application/json")
                    .body(List.of(Map.of("menuItemKey", "smart-home", "enabled", false)))
                    .when().put("/api/manager/menu-config")
                    .then().statusCode(200);
            // ceiling amendment rule 2: the hotel doesn't offer it, so the
            // room can't enable it
            given().header("Authorization", "Bearer " + token)
                    .contentType("application/json")
                    .body(List.of(Map.of("menuItemKey", "smart-home", "enabled", true)))
                    .when().put("/api/manager/rooms/" + roomId + "/menu-config")
                    .then().statusCode(409)
                    .body("code", equalTo("item-disabled-at-property"))
                    .body("details", hasSize(1))
                    .body("details[0].reference", equalTo("smart-home"));
            // rejected atomically — the room scope still has no rows
            given().header("Authorization", "Bearer " + token)
                    .when().get("/api/manager/rooms/" + roomId + "/menu-config")
                    .then().statusCode(200)
                    .body("$", hasSize(0));
        } finally {
            given().header("Authorization", "Bearer " + token)
                    .contentType("application/json").body(List.of())
                    .when().put("/api/manager/menu-config")
                    .then().statusCode(200);
            given().header("Authorization", "Bearer " + token)
                    .when().delete("/api/manager/rooms/" + roomId)
                    .then().statusCode(204);
        }
    }

    @Test
    void aRoomEnableRowIsInertUnderTheCeiling() {
        String token = token();
        int roomId = given().header("Authorization", "Bearer " + token)
                .contentType("application/json")
                .body(Map.of("code", "T19-ceil2", "displayName", "Decke"))
                .when().post("/api/manager/rooms")
                .then().statusCode(201).extract().path("id");
        try {
            // forge the pre-amendment state the API no longer allows (rules
            // 2/3 reject it): property disables info while a room row
            // explicitly enables it
            QuarkusTransaction.requiringNew().run(() -> {
                entityManager.createNativeQuery("insert into menu_item_config (menu_item_key, room_id, enabled)"
                        + " values ('info', null, false)").executeUpdate();
                entityManager.createNativeQuery("insert into menu_item_config (menu_item_key, room_id, enabled)"
                        + " values ('info', " + roomId + ", true)").executeUpdate();
            });
            // ceiling resolution: the room-enable row cannot resurrect the
            // item — a room card leading to it is rejected as disabled
            given().header("Authorization", "Bearer " + token)
                    .contentType("application/json")
                    .body(List.of(Map.of("module", "info", "card", "check-out")))
                    .when().put("/api/manager/rooms/" + roomId + "/action-cards")
                    .then().statusCode(409)
                    .body("code", equalTo("target-disabled"))
                    .body("details[0].scope", equalTo("room:" + roomId))
                    .body("details[0].reference", equalTo("info"));
        } finally {
            QuarkusTransaction.requiringNew().run(() -> entityManager
                    .createNativeQuery("delete from menu_item_config where menu_item_key = 'info'")
                    .executeUpdate());
            given().header("Authorization", "Bearer " + token)
                    .when().delete("/api/manager/rooms/" + roomId)
                    .then().statusCode(204);
        }
    }

    @Test
    void duplicateNullScopeRowIsRejectedByTheDatabase() {
        // UNIQUE NULLS NOT DISTINCT (menu_item_key, room_id): two property-
        // scope rows for the same key must violate the constraint
        assertThrows(RuntimeException.class, () -> QuarkusTransaction.requiringNew().run(() -> {
            entityManager.createNativeQuery(
                    "insert into menu_item_config (menu_item_key, room_id, enabled) values ('services', null, false)")
                    .executeUpdate();
            entityManager.createNativeQuery(
                    "insert into menu_item_config (menu_item_key, room_id, enabled) values ('services', null, true)")
                    .executeUpdate();
        }));
    }
}
