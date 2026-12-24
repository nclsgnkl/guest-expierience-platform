package de.gxp.menu;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasSize;

import java.util.Arrays;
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
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.response.ValidatableResponse;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** Choosing widgets from what the modules offer: the sets of both scopes and what is refused. */
@QuarkusTest
class WidgetConfigTest {

    private static final String PROPERTY = "/api/manager/widgets";
    private static final Map<String, String> DEPARTURES = Map.of("module", "transit", "widget", "departures");
    private static final List<?> STORED = List.of(
            Map.of("module", "transit", "widget", "departures", "settings", Map.of()));
    private static final List<?> TRANSIT_OFF = List.of(Map.of("menuItemKey", "transit", "enabled", false));

    @Inject
    EntityManager entityManager;

    private String token;
    private int roomId;
    private String room;

    @BeforeEach
    void seed() {
        token = ManagerFixtures.login();
        MenuFixtures.enableTransit(entityManager);
        roomId = given().header("Authorization", "Bearer " + token)
                .contentType("application/json").body(Map.of("code", "widgets", "displayName", "Widgets"))
                .when().post("/api/manager/rooms")
                .then().statusCode(201).extract().path("id");
        room = "/api/manager/rooms/" + roomId;
    }

    @AfterEach
    void cleanUp() {
        given().header("Authorization", "Bearer " + token).when().delete(room).then().statusCode(204);
        put(PROPERTY, List.of()).statusCode(200);
        MenuFixtures.resetPropertyConfig(entityManager);
    }

    private ValidatableResponse put(String path, List<?> body) {
        return given().header("Authorization", "Bearer " + token)
                .contentType("application/json").body(body)
                .when().put(path).then();
    }

    private ValidatableResponse get(String path) {
        return given().header("Authorization", "Bearer " + token).when().get(path).then();
    }

    @Test
    void theCatalogueListsTheModulesWidgetsWhateverIsEnabled() {
        MenuFixtures.resetPropertyConfig(entityManager);

        get("/api/manager/home-catalogue").statusCode(200)
                .body("widgets", equalTo(List.of(Map.of("module", "transit", "widget", "departures",
                        "title", Map.of("de", "Abfahrten", "en", "Departures"), "fields", List.of()),
                        Map.of("module", "weather", "widget", "forecast",
                                "title", Map.of("de", "Wetter heute", "en", "Weather today"),
                                "fields", List.of()))));
    }

    @Test
    void aRoomsOwnSetIsStoredBesideThePropertysAndCanBeCleared() {
        put(PROPERTY, List.of(DEPARTURES)).statusCode(200).body("$", equalTo(STORED));
        get(room + "/widgets").statusCode(200).body("$", hasSize(0));

        put(room + "/widgets", List.of(DEPARTURES)).statusCode(200);
        put(PROPERTY, List.of()).statusCode(200);
        get(room + "/widgets").statusCode(200).body("$", equalTo(STORED));
        get(PROPERTY).statusCode(200).body("$", hasSize(0));

        put(room + "/widgets", List.of()).statusCode(200);
        get(room + "/widgets").statusCode(200).body("$", hasSize(0));
    }

    static Stream<Arguments> refused() {
        return Stream.of(
                Arguments.of("a widget the module does not offer",
                        List.of(Map.of("module", "transit", "widget", "arrivals")), "unknown-widget"),
                Arguments.of("a module without widgets",
                        List.of(Map.of("module", "info", "widget", "departures")), "unknown-widget"),
                Arguments.of("an unknown module",
                        List.of(Map.of("module", "spa", "widget", "departures")), "unknown-widget"),
                Arguments.of("the same widget twice", List.of(DEPARTURES, DEPARTURES), "duplicate-widget"),
                Arguments.of("no widget", List.of(Map.of("module", "transit")), "validation-failed"),
                Arguments.of("start values before the module has content",
                        List.of(Map.of("module", "transit", "widget", "departures",
                                "settings", Map.of("stop", List.of("a")))), "value-not-offered"),
                Arguments.of("null", Arrays.asList(DEPARTURES, null), "validation-failed"));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("refused")
    void anInvalidChoiceIs400AndChangesNothing(String name, List<?> widgets, String code) {
        put(PROPERTY, List.of(DEPARTURES)).statusCode(200);

        put(PROPERTY, widgets).statusCode(400).body("code", equalTo(code));

        get(PROPERTY).statusCode(200).body("$", equalTo(STORED));
    }

    @Test
    void aWidgetOfASectionDisabledInItsScopeOrAnInheritingRoomIs409() {
        put(room + "/menu-config", TRANSIT_OFF).statusCode(200);

        put(room + "/widgets", List.of(DEPARTURES)).statusCode(409)
                .body("code", equalTo("target-disabled"))
                .body("details[0].scope", equalTo("room:" + roomId))
                .body("details[0].reference", equalTo("transit"));
        put(PROPERTY, List.of(DEPARTURES)).statusCode(409)
                .body("code", equalTo("target-disabled"))
                .body("details", hasSize(1))
                .body("details[0].scope", equalTo("room:" + roomId))
                .body("details[0].reference", equalTo("transit/departures"));

        get(PROPERTY).statusCode(200).body("$", hasSize(0));
    }

    @Test
    void aRoomKeepsItsOwnWidgetsWhenItWouldInheritOneOfADisabledSection() {
        // the modules offer a single widget: this one is from a version that had another
        QuarkusTransaction.requiringNew().run(() -> entityManager.createNativeQuery(
                "insert into widget_config (room_id, sort_index, module_key, widget_key) values (" + roomId
                        + ", 0, 'info', 'former')").executeUpdate());
        put(room + "/menu-config", TRANSIT_OFF).statusCode(200);
        put(PROPERTY, List.of(DEPARTURES)).statusCode(200);

        put(room + "/widgets", List.of()).statusCode(409)
                .body("code", equalTo("target-disabled"))
                .body("details", hasSize(1))
                .body("details[0].scope", equalTo("room:" + roomId))
                .body("details[0].reference", equalTo("transit/departures"));

        get(room + "/widgets").statusCode(200).body("widget", equalTo(List.of("former")));
    }

    @Test
    void anUnknownRoomIs404() {
        get("/api/manager/rooms/999999/widgets").statusCode(404);
        put("/api/manager/rooms/999999/widgets", List.of()).statusCode(404);
    }
}
