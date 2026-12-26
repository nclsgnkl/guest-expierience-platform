package de.gxp.guest;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;

import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.Map;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.PropertyFixtures;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.response.Response;
import io.restassured.response.ValidatableResponse;
import io.restassured.specification.RequestSpecification;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import de.gxp.infrastructure.testsupport.ManagerFixtures;

/**
 * The whole-record preference write — 204 lands on the
 * active stay and shows in the next session read; nulls clear the override;
 * a value outside the offered set is the named 400; a vacant room the named
 * 409 (the kiosk's fire-and-forget write treats both as normal). What the
 * manager sets for a stay is only where it starts.
 */
@QuarkusTest
class GuestPreferenceTest {

    @Inject
    EntityManager entityManager;

    private long roomId;
    private String deviceToken;
    private String adminToken;

    @BeforeEach
    void seed() {
        adminToken = ManagerFixtures.login();
        roomId = ((Number) entityManager
                .createNativeQuery("select id from room where code = '1'")
                .getSingleResult()).longValue();
        deviceToken = DeviceFixtures.seedDevice(entityManager, roomId, "Pref-Kiosk");
    }

    @AfterEach
    void cleanUp() {
        DeviceFixtures.deleteDevice(entityManager, deviceToken);
        QuarkusTransaction.requiringNew().run(() -> entityManager
                .createNativeQuery("delete from stay where room_id = :id")
                .setParameter("id", roomId).executeUpdate());
    }

    private Response createActiveStay() {
        return createActiveStay(Map.of());
    }

    private Response createActiveStay(Map<String, Object> startValues) {
        Map<String, Object> stay = new HashMap<>(Map.of("roomId", roomId, "displayName", "Gast",
                "checkIn", OffsetDateTime.now().minusHours(1).toString(),
                "checkOut", OffsetDateTime.now().plusHours(3).toString(),
                "status", "BOOKED"));
        stay.putAll(startValues);
        return asManager().body(stay)
                .when().post("/api/manager/stays")
                .then().statusCode(201).extract().response();
    }

    private RequestSpecification asManager() {
        return given().header("Authorization", "Bearer " + adminToken).contentType("application/json");
    }

    private ValidatableResponse content() {
        return given().header("Authorization", "Bearer " + deviceToken)
                .when().get("/api/guest/content")
                .then().statusCode(200);
    }

    private void defaultsOfTheRoom(String language, String appearance) {
        Map<String, Object> room = new HashMap<>(Map.of("code", "1", "displayName", "Zimmer 1"));
        room.put("defaultLanguage", language);
        room.put("defaultAppearance", appearance);
        asManager().body(room).when().put("/api/manager/rooms/" + roomId).then().statusCode(200);
    }

    private String stayKey() {
        return given().header("Authorization", "Bearer " + deviceToken)
                .when().get("/api/guest/content")
                .then().statusCode(200).extract().path("stayKey");
    }

    private Response putPreferences(Map<String, Object> preferences) {
        String key = stayKey();
        return putPreferences(key == null ? "of-no-stay" : key, preferences);
    }

    private Response putPreferences(String stayKey, Map<String, Object> preferences) {
        Map<String, Object> body = new HashMap<>(preferences);
        body.put("stayKey", stayKey);
        return given().header("Authorization", "Bearer " + deviceToken)
                .contentType("application/json").body(body)
                .when().put("/api/guest/preferences")
                .then().extract().response();
    }

    @Test
    void theWriteLandsOnTheActiveStayAndShowsInTheNextSession() {
        createActiveStay();
        var write = putPreferences(Map.of("language", "en", "appearance", "dark"));
        assertEquals(204, write.statusCode());
        given().header("Authorization", "Bearer " + deviceToken)
                .when().get("/api/guest/content")
                .then().statusCode(200)
                .body("preference.language", equalTo("en"))
                .body("preference.appearance", equalTo("dark"));

        // whole-record semantics: nulls clear the override (follow the defaults)
        Map<String, Object> clear = new HashMap<>();
        clear.put("language", null);
        clear.put("appearance", null);
        assertEquals(204, putPreferences(clear).statusCode());
        given().header("Authorization", "Bearer " + deviceToken)
                .when().get("/api/guest/content")
                .then().statusCode(200)
                .body("preference.language", nullValue())
                .body("preference.appearance", nullValue());
    }

    @Test
    void whatTheGuestChoseSurvivesWhatTheManagerSaves() {
        Response created = createActiveStay(Map.of("language", "de"));
        assertEquals(204, putPreferences(Map.of("language", "en")).statusCode());

        // the version the manager read before the guest chose is still the current one
        Map<String, Object> extended = new HashMap<>(created.jsonPath().getMap("$"));
        extended.put("checkOut", OffsetDateTime.now().plusDays(2).toString());
        extended.put("appearance", "dark");
        asManager().header("If-Match", created.header("ETag")).body(extended)
                .when().put("/api/manager/stays/" + created.path("id"))
                .then().statusCode(200)
                .body("language", equalTo("de"));

        content().body("preference.language", equalTo("en"))
                .body("preference.appearance", nullValue())
                .body("settings.defaultLanguage", equalTo("de"))
                .body("settings.defaultAppearance", equalTo("dark"));
    }

    @Test
    void theStayStartsWithItsOwnValuesThenThoseOfTheRoomThenThoseOfTheProperty() {
        defaultsOfTheRoom("en", null);
        try {
            createActiveStay(Map.of("language", "de"));
            content().body("settings.defaultLanguage", equalTo("de"))
                    .body("settings.defaultAppearance", equalTo("light"))
                    .body("preference.language", nullValue());

            QuarkusTransaction.requiringNew().run(() -> entityManager
                    .createNativeQuery("update stay set check_out = now() where room_id = :id")
                    .setParameter("id", roomId).executeUpdate());
            content().body("settings.defaultLanguage", equalTo("en"));

            createActiveStayFromNow();
            content().body("settings.defaultLanguage", equalTo("en"));
        } finally {
            defaultsOfTheRoom(null, null);
        }
    }

    private void createActiveStayFromNow() {
        QuarkusTransaction.requiringNew().run(() -> entityManager.createNativeQuery(
                "insert into stay (room_id, display_name, check_in, check_out, status)"
                        + " values (:id, 'Gast', now(), now() + interval '1 hour', 'BOOKED')")
                .setParameter("id", roomId).executeUpdate());
    }

    @Test
    void aStartValueThatIsNoLongerOfferedGivesWayToTheNextOne() {
        createActiveStay(Map.of("appearance", "system"));

        // a kiosk refuses content whose default is not among the options
        PropertyFixtures.withoutSystemAppearance(adminToken,
                () -> content().body("settings.defaultAppearance", equalTo("light")));
        content().body("settings.defaultAppearance", equalTo("system"));
    }

    @Test
    void theSystemDefaultIsStoredLikeAnyOtherChoice() {
        createActiveStay();
        assertEquals(204, putPreferences(Map.of("appearance", "system")).statusCode());
        given().header("Authorization", "Bearer " + deviceToken)
                .when().get("/api/guest/content")
                .then().statusCode(200)
                .body("preference.appearance", equalTo("system"));
    }

    @Test
    void aValueOutsideTheOfferedSetIsTheNamed400() {
        createActiveStay();
        var response = putPreferences(Map.of("language", "fr"));
        assertEquals(400, response.statusCode());
        assertEquals("value-not-offered", response.path("code"));
        var appearance = putPreferences(Map.of("appearance", "sepia"));
        assertEquals(400, appearance.statusCode());
        assertEquals("value-not-offered", appearance.path("code"));
    }

    @Test
    void aVacantRoomIsTheNamed409() {
        var response = putPreferences(Map.of("language", "en"));
        assertEquals(409, response.statusCode());
        assertEquals("room-vacant", response.path("code"));
    }

    @Test
    void whatTheGuestBeforeChoseDoesNotLandInTheNextStay() {
        createActiveStay();
        String before = stayKey();
        QuarkusTransaction.requiringNew().run(() -> entityManager
                .createNativeQuery("update stay set check_out = now() - interval '1 second' where room_id = :id")
                .setParameter("id", roomId).executeUpdate());
        createActiveStayFromNow();

        var response = putPreferences(before, Map.of("language", "en", "appearance", "dark"));

        assertEquals(409, response.statusCode());
        assertEquals("stay-changed", response.path("code"));
        given().header("Authorization", "Bearer " + deviceToken)
                .when().get("/api/guest/content")
                .then().statusCode(200)
                .body("preference.language", nullValue())
                .body("preference.appearance", nullValue());
    }

    @Test
    void withoutTheStayItBelongsToNothingIsWritten() {
        createActiveStay();
        var response = putPreferences(null, Map.of("language", "en"));
        assertEquals(400, response.statusCode());
        assertEquals("validation-failed", response.path("code"));
    }
}
