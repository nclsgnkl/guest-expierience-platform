package de.gxp.modules.wlan;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.anEmptyMap;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.logging.LogRecord;
import java.util.stream.Stream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.LogSweep;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.MenuFixtures;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.response.ValidatableResponse;
import io.restassured.specification.RequestSpecification;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** The guest WiFi settings, from the manager API to the kiosk. */
@QuarkusTest
class WlanModuleTest {

    private static final String PATH = "/api/manager/modules/wlan";
    private static final String GUEST = "menu.items.find { it.key == 'wlan' }.module";

    /** Deliberately unique: the tests search whole responses and logs for it. */
    private static final String SECRET = "Passwort-Fixture-4711";

    @Inject
    EntityManager entityManager;

    private String token;
    private String deviceToken;
    private long auditMark;

    @BeforeEach
    void seed() {
        token = ManagerFixtures.login();
        auditMark = ((Number) entityManager.createNativeQuery("select coalesce(max(id), 0) from audit_entry")
                .getSingleResult()).longValue();
        long roomId = ((Number) entityManager.createNativeQuery("select id from room where code = '1'")
                .getSingleResult()).longValue();
        deviceToken = DeviceFixtures.seedDevice(entityManager, roomId, "Wlan-Kiosk");
        // the section ships disabled
        QuarkusTransaction.requiringNew().run(() -> entityManager
                .createNativeQuery("insert into menu_item_config (menu_item_key, room_id, enabled)"
                        + " values ('wlan', null, true)"
                        + " on conflict (menu_item_key, room_id) do update set enabled = true")
                .executeUpdate());
    }

    @AfterEach
    void cleanUp() {
        DeviceFixtures.deleteDevice(entityManager, deviceToken);
        QuarkusTransaction.requiringNew().run(() -> {
            entityManager.createNativeQuery("delete from module_content").executeUpdate();
            entityManager.createNativeQuery("delete from audit_entry where id > :mark")
                    .setParameter("mark", auditMark).executeUpdate();
            entityManager.createNativeQuery("delete from menu_item_config where menu_item_key = 'wlan'")
                    .executeUpdate();
        });
        MenuFixtures.restoreCatalogueOptOut(entityManager);
    }

    private RequestSpecification admin() {
        return given().header("Authorization", "Bearer " + token).contentType("application/json");
    }

    private static Map<String, Object> wpa(String ssid, String password) {
        return new HashMap<>(Map.of("ssid", ssid, "security", "WPA", "password", password, "hidden", false));
    }

    private static Map<String, Object> with(String field, Object value) {
        Map<String, Object> body = wpa("Gast", SECRET);
        body.put(field, value);
        return body;
    }

    private static Map<String, Object> without(String field) {
        Map<String, Object> body = wpa("Gast", SECRET);
        body.remove(field);
        return body;
    }

    /** What GET answers for an open network, so it must be accepted back. */
    private static Map<String, Object> openWithNullPassword() {
        Map<String, Object> body = with("password", null);
        body.put("security", "OPEN");
        return body;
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
    void nameAndPasswordAreStoredExactlyAsSent() {
        admin().when().get(PATH).then().statusCode(404).body("code", equalTo("module-content-missing"));

        put(wpa("  Gäste WLAN  ", "  pass word;\\\"  ")).statusCode(200);

        admin().when().get(PATH).then().statusCode(200)
                .body("ssid", equalTo("  Gäste WLAN  "))
                .body("password", equalTo("  pass word;\\\"  "))
                .body("security", equalTo("WPA"))
                .body("hidden", equalTo(false))
                .body("note", anEmptyMap());
    }

    static Stream<Arguments> accepted() {
        return Stream.of(
                Arguments.of("32-byte name", with("ssid", "ä".repeat(16))),
                Arguments.of("shortest password", with("password", "12345678")),
                Arguments.of("longest password", with("password", "x".repeat(63))),
                Arguments.of("63-byte password", with("password", "ä".repeat(31) + "x")),
                Arguments.of("longest note", with("note", Map.of("de", "x".repeat(240), "en", "y".repeat(240)))),
                Arguments.of("empty note", with("note", Map.of())),
                Arguments.of("null note", with("note", null)),
                Arguments.of("open network", Map.of("ssid", "Gast", "security", "OPEN", "hidden", true)),
                Arguments.of("open network, password null", openWithNullPassword()));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("accepted")
    void contentAtTheLimitsIsAccepted(String name, Map<String, Object> body) {
        put(body).statusCode(200);
        admin().when().get(PATH).then().statusCode(200).body("ssid", equalTo(body.get("ssid")));
    }

    static Stream<Arguments> rejected() {
        return Stream.of(
                Arguments.of("empty name", "validation-failed", with("ssid", "")),
                Arguments.of("33-character name", "validation-failed", with("ssid", "x".repeat(33))),
                Arguments.of("33-byte name", "validation-failed", with("ssid", "ä".repeat(16) + "x")),
                Arguments.of("U+0000 in name", "invalid-text", with("ssid", "a\0b")),
                Arguments.of("short password", "validation-failed", with("password", "1234567")),
                Arguments.of("long password", "validation-failed",
                        with("password", SECRET + "x".repeat(64 - SECRET.length()))),
                Arguments.of("64-byte password", "validation-failed", with("password", "ä".repeat(32))),
                Arguments.of("U+0000 in password", "invalid-text", with("password", SECRET + "\0")),
                Arguments.of("WPA without password", "validation-failed", without("password")),
                Arguments.of("open with password", "validation-failed", with("security", "OPEN")),
                Arguments.of("missing hidden", "validation-failed", without("hidden")),
                Arguments.of("line feed in note", "invalid-text", with("note", Map.of("de", "eins\nzwei"))),
                Arguments.of("line separator in note", "invalid-text",
                        with("note", Map.of("de", "eins", "en", "one\u2028two"))),
                Arguments.of("long note", "invalid-text", with("note", Map.of("de", "x".repeat(241)))),
                Arguments.of("blank note", "invalid-text", with("note", Map.of("de", " "))),
                Arguments.of("note without main language", "missing-main-language",
                        with("note", Map.of("en", "Hallway"))),
                Arguments.of("unknown placeholder", "unknown-placeholder",
                        with("note", Map.of("de", "{stay.checkout}"))));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("rejected")
    void invalidContentIsRejectedWithoutQuotingThePasswordAndNothingChanges(String name, String code,
            Map<String, Object> body) {
        put(wpa("Vorher", "bleibt-bestehen")).statusCode(200);

        String error = put(body).statusCode(400).body("code", equalTo(code)).extract().asString();

        assertFalse(error.contains(SECRET), error);
        admin().when().get(PATH).then().statusCode(200).body("ssid", equalTo("Vorher"));
    }

    @Test
    void anUnknownSecurityModeIsRejected() {
        String error = put(with("security", "WEP")).statusCode(400).extract().asString();

        assertFalse(error.contains(SECRET), error);
    }

    @Test
    void aVacantRoomsKioskGetsTheSettingsWithTheNoteResolvedPerLanguage() {
        put(with("note", Map.of("de", "Netz von {property.name}"))).statusCode(200);

        guest()
                .body("occupancy", equalTo("VACANT"))
                .body(GUEST + ".ssid", equalTo("Gast"))
                .body(GUEST + ".security", equalTo("WPA"))
                .body(GUEST + ".password", equalTo(SECRET))
                .body(GUEST + ".hidden", equalTo(false))
                // no English note authored: the main language stands in
                .body(GUEST + ".note.de", equalTo("Netz von Meine Unterkunft"))
                .body(GUEST + ".note.en", equalTo("Netz von Meine Unterkunft"));
    }

    @Test
    void aMainLanguageChangedAfterSavingFallsBackToTheAuthoredText() {
        put(with("note", Map.of("de", "Router im Flur"))).statusCode(200);
        setMainLanguage("en");
        try {
            guest()
                    .body(GUEST + ".password", equalTo(SECRET))
                    .body(GUEST + ".note.de", equalTo("Router im Flur"))
                    .body(GUEST + ".note.en", equalTo("Router im Flur"));
        } finally {
            setMainLanguage("de");
        }
    }

    private void setMainLanguage(String language) {
        QuarkusTransaction.requiringNew().run(() -> entityManager
                .createNativeQuery("update property set main_language = :language")
                .setParameter("language", language)
                .executeUpdate());
    }

    @Test
    void anOpenNetworkReachesTheKioskWithoutPasswordOrNote() {
        put(Map.of("ssid", "Gast", "security", "OPEN", "hidden", true)).statusCode(200);

        guest()
                .body(GUEST + ".security", equalTo("OPEN"))
                .body(GUEST + ".password", nullValue())
                .body(GUEST + ".hidden", equalTo(true))
                .body(GUEST + ".note", anEmptyMap());
    }

    @Test
    void aChangeIsAuditedWithoutContent() {
        put(wpa("Gast", SECRET)).statusCode(200);

        List<?> rows = entityManager
                .createNativeQuery("select actor, action, entity, entity_id, field from audit_entry where id > :mark")
                .setParameter("mark", auditMark).getResultList();
        assertEquals(1, rows.size());
        assertEquals(Arrays.asList("admin", "replace", "module-content", "wlan", null),
                Arrays.asList((Object[]) rows.get(0)));
    }

    @Test
    void theAuditLogNamesWhatChangedInAReplacedContent() {
        put(wpa("Gast", SECRET)).statusCode(200);
        put(wpa("Gast-neu", SECRET + "2")).statusCode(200);

        String entry = admin().when().get("/api/manager/audit?size=1").then().statusCode(200)
                .body("entries[0].entityId", equalTo("wlan"))
                .body("entries[0].fields", equalTo(List.of("password", "ssid")))
                .extract().asString();
        assertFalse(entry.contains(SECRET) || entry.contains("Gast"));
    }

    @Test
    void thePasswordNeverReachesTheLog() {
        LogSweep logs = new LogSweep();
        logs.start();
        try {
            put(wpa("Gast", SECRET)).statusCode(200);
            admin().when().get(PATH).then().statusCode(200);
            guest();
            put(with("note", Map.of("de", "a\nb"))).statusCode(400);
            put(with("security", "OPEN")).statusCode(400);
            admin().contentType("application/json").header("If-Match", "\"stale\"").body(wpa("Gast", SECRET))
                    .when().put(PATH).then().statusCode(412);
            // unreadable content: the module is left out and reported
            QuarkusTransaction.requiringNew().run(() -> entityManager
                    .createNativeQuery("update module_content set content = cast(:content as jsonb)")
                    .setParameter("content", "{\"password\": \"" + SECRET + "\"}")
                    .executeUpdate());
            guest().body(GUEST, nullValue());
            admin().when().get(PATH).then().statusCode(409);

            assertFalse(logs.records().isEmpty(), "the left out module must be logged");
            for (LogRecord record : logs.records()) {
                String line = record.getMessage() + " " + Arrays.toString(record.getParameters());
                assertFalse(line.contains(SECRET), line);
                assertNull(record.getThrown(), "no exception, its message may quote the content");
            }
        } finally {
            logs.stop();
        }
    }

    @Test
    void aDeviceTokenCanNeitherReadNorReplaceTheSettings() {
        given().header("Authorization", "Bearer " + deviceToken)
                .when().get(PATH).then().statusCode(403);
        given().header("Authorization", "Bearer " + deviceToken).contentType("application/json")
                .body(wpa("Gast", SECRET))
                .when().put(PATH).then().statusCode(403);
    }
}
