package de.gxp.menu;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasItems;
import static org.hamcrest.Matchers.hasSize;

import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.MenuFixtures;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.response.ValidatableResponse;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** Choosing cards from what the modules offer: the sets of both scopes and what is refused. */
@QuarkusTest
class ActionCardTest {

    private static final String PROPERTY_CARDS = "/api/manager/action-cards";
    private static final Map<String, String> CHECK_OUT = Map.of("module", "info", "card", "check-out");
    private static final Map<String, String> GUEST_WIFI = Map.of("module", "wlan", "card", "guest-wifi");

    @Inject
    EntityManager entityManager;

    private String token;

    @BeforeEach
    void enableWlan() {
        token = ManagerFixtures.login();
        MenuFixtures.enableWlan(entityManager);
    }

    @AfterEach
    void cleanUp() {
        put(PROPERTY_CARDS, List.of()).statusCode(200);
        MenuFixtures.resetPropertyConfig(entityManager);
    }

    private ValidatableResponse put(String path, List<?> body) {
        return given().header("Authorization", "Bearer " + token)
                .contentType("application/json").body(body)
                .when().put(path).then();
    }

    private ValidatableResponse get(String path) {
        return given().header("Authorization", "Bearer " + token)
                .when().get(path).then().statusCode(200);
    }

    private int createRoom(String code) {
        return given().header("Authorization", "Bearer " + token)
                .contentType("application/json")
                .body(Map.of("code", code, "displayName", code))
                .when().post("/api/manager/rooms")
                .then().statusCode(201).extract().path("id");
    }

    private void deleteRoom(int roomId) {
        given().header("Authorization", "Bearer " + token)
                .when().delete("/api/manager/rooms/" + roomId)
                .then().statusCode(204);
    }

    @Test
    void theCatalogueListsTheModulesCardsWhateverIsEnabled() {
        MenuFixtures.resetPropertyConfig(entityManager);

        get("/api/manager/home-catalogue")
                .body("cards.collect { it.module + '/' + it.card }", hasItems("info/check-out", "wlan/guest-wifi"))
                .body("cards.find { it.module == 'wlan' }.icon", equalTo("phosphorWifiHigh"))
                .body("cards.find { it.module == 'wlan' }.title",
                        equalTo(Map.of("de", "Gäste-WLAN", "en", "Guest Wi-Fi")))
                // raw: the time is the stay's
                .body("cards.find { it.module == 'info' }.description.de",
                        equalTo("Bis {stay.checkOut|time} Uhr am Abreisetag"));
    }

    @Test
    void theListsOrderIsKept() {
        for (List<Map<String, String>> order : List.of(List.of(GUEST_WIFI, CHECK_OUT),
                List.of(CHECK_OUT, GUEST_WIFI))) {
            put(PROPERTY_CARDS, order).statusCode(200).body("$", equalTo(order));
            get(PROPERTY_CARDS).body("$", equalTo(order));
        }
    }

    static Stream<Arguments> refused() {
        return Stream.of(
                Arguments.of("a card the module does not offer",
                        List.of(Map.of("module", "info", "card", "guest-wifi")), "unknown-card"),
                Arguments.of("a module without cards",
                        List.of(Map.of("module", "transit", "card", "check-out")), "unknown-card"),
                Arguments.of("an unknown module",
                        List.of(Map.of("module", "spa", "card", "check-out")), "unknown-card"),
                Arguments.of("the same card twice", List.of(CHECK_OUT, GUEST_WIFI, CHECK_OUT), "duplicate-card"),
                Arguments.of("no module", List.of(Map.of("card", "check-out")), "validation-failed"),
                Arguments.of("five cards",
                        List.of(CHECK_OUT, GUEST_WIFI, CHECK_OUT, GUEST_WIFI, CHECK_OUT), "too-many-cards"));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("refused")
    void anInvalidChoiceIs400AndChangesNothing(String name, List<?> cards, String code) {
        put(PROPERTY_CARDS, List.of(GUEST_WIFI)).statusCode(200);

        put(PROPERTY_CARDS, cards).statusCode(400).body("code", equalTo(code));

        get(PROPERTY_CARDS).body("$", equalTo(List.of(GUEST_WIFI)));
    }

    @Test
    void cardOfASectionDisabledInItsScopeIs409() {
        put("/api/manager/menu-config", List.of(Map.of("menuItemKey", "info", "enabled", false))).statusCode(200);

        put(PROPERTY_CARDS, List.of(CHECK_OUT)).statusCode(409)
                .body("code", equalTo("target-disabled"))
                .body("details[0].scope", equalTo("property"))
                .body("details[0].reference", equalTo("info"));
    }

    @Test
    void aPropertyCardStrandedInAnInheritingRoomIs409ListingCardAndRoom() {
        int roomId = createRoom("T20-inh2");
        try {
            // the room opts out of info and has no cards of its own: it inherits the property's
            put("/api/manager/rooms/" + roomId + "/menu-config",
                    List.of(Map.of("menuItemKey", "info", "enabled", false))).statusCode(200);

            put(PROPERTY_CARDS, List.of(CHECK_OUT)).statusCode(409)
                    .body("code", equalTo("target-disabled"))
                    .body("details", hasSize(1))
                    .body("details[0].scope", equalTo("room:" + roomId))
                    .body("details[0].reference", equalTo("info/check-out"));

            get(PROPERTY_CARDS).body("$", hasSize(0));
        } finally {
            deleteRoom(roomId);
        }
    }

    @Test
    void aRoomWithOwnCardsIsNotCheckedOnAPropertyCardPut() {
        int roomId = createRoom("T20-own2");
        try {
            put("/api/manager/rooms/" + roomId + "/menu-config",
                    List.of(Map.of("menuItemKey", "info", "enabled", false))).statusCode(200);
            put("/api/manager/rooms/" + roomId + "/action-cards", List.of(GUEST_WIFI)).statusCode(200);

            put(PROPERTY_CARDS, List.of(CHECK_OUT)).statusCode(200).body("$", hasSize(1));
        } finally {
            put(PROPERTY_CARDS, List.of()).statusCode(200);
            deleteRoom(roomId);
        }
    }

    @Test
    void aRoomKeepsItsOwnCardsWhenItWouldInheritOneOfADisabledSection() {
        int roomId = createRoom("T20-own3");
        String path = "/api/manager/rooms/" + roomId + "/action-cards";
        try {
            put(path, List.of(GUEST_WIFI)).statusCode(200);
            put("/api/manager/rooms/" + roomId + "/menu-config",
                    List.of(Map.of("menuItemKey", "info", "enabled", false))).statusCode(200);
            put(PROPERTY_CARDS, List.of(CHECK_OUT)).statusCode(200);

            put(path, List.of()).statusCode(409)
                    .body("code", equalTo("target-disabled"))
                    .body("details", hasSize(1))
                    .body("details[0].scope", equalTo("room:" + roomId))
                    .body("details[0].reference", equalTo("info/check-out"));

            get(path).body("$", equalTo(List.of(GUEST_WIFI)));
            put("/api/manager/menu-config", List.of(Map.of("menuItemKey", "wlan", "enabled", true))).statusCode(200);
        } finally {
            put(PROPERTY_CARDS, List.of()).statusCode(200);
            deleteRoom(roomId);
        }
    }

    @Test
    void aRoomsOwnSetIsStoredBesideThePropertysAndCanBeCleared() {
        int roomId = createRoom("T20-own");
        String path = "/api/manager/rooms/" + roomId + "/action-cards";
        try {
            put(PROPERTY_CARDS, List.of(GUEST_WIFI)).statusCode(200);
            put(path, List.of(CHECK_OUT)).statusCode(200);
            get(path).body("$", equalTo(List.of(CHECK_OUT)));
            get(PROPERTY_CARDS).body("$", equalTo(List.of(GUEST_WIFI)));

            put(path, List.of()).statusCode(200);
            get(path).body("$", hasSize(0));
        } finally {
            deleteRoom(roomId);
        }
    }
}
