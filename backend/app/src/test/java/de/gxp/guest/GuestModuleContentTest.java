package de.gxp.guest;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.FormatStyle;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.logging.LogRecord;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.LogSweep;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.MenuFixtures;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.response.ValidatableResponse;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/**
 * Module content on the guest wire: resolved per offered language, in both
 * occupancy states, only for offered sections, and a failing module left out.
 */
@QuarkusTest
class GuestModuleContentTest {

    private static final ZoneId PROPERTY_TZ = ZoneId.of("Europe/Berlin");

    /** Deliberately unique: the tests search whole payloads and logs for it. */
    private static final String SECRET = "Meeresrauschen-Fixture-77";

    private static final String CHECK_OUT_DE = "{stay.checkOut|date}, {stay.checkOut|time} Uhr";
    private static final String CHECK_OUT_EN = "{stay.checkOut|date}, {stay.checkOut|time}";

    private static final String INFO = "menu.items.find { it.key == 'info' }.module";

    @Inject
    EntityManager entityManager;

    private long roomId;
    private String deviceToken;

    @BeforeEach
    void seed() {
        roomId = ((Number) entityManager
                .createNativeQuery("select id from room where code = '1'")
                .getSingleResult()).longValue();
        deviceToken = DeviceFixtures.seedDevice(entityManager, roomId, "Module-Kiosk");
    }

    @AfterEach
    void cleanUp() {
        DeviceFixtures.deleteDevice(entityManager, deviceToken);
        QuarkusTransaction.requiringNew().run(() -> {
            entityManager.createNativeQuery("delete from module_content").executeUpdate();
            entityManager.createNativeQuery("delete from stay where room_id = :id")
                    .setParameter("id", roomId).executeUpdate();
            entityManager.createNativeQuery("delete from menu_item_config where menu_item_key = 'info'")
                    .executeUpdate();
            entityManager.createNativeQuery("delete from action_card_config").executeUpdate();
        });
        MenuFixtures.resetPropertyConfig(entityManager);
    }

    private void authorInfo() {
        given().header("Authorization", "Bearer " + ManagerFixtures.login())
                .contentType("application/json")
                .body(Map.of("topics", List.of(
                        Map.of("id", "check-out", "title", Map.of("de", "Abreise"),
                                "lede", Map.of("de", "Bis {stay.checkOut|time} Uhr"),
                                "rows", List.of(
                                        Map.of("label", Map.of("de", "Check-out"), "style", "FACT",
                                                "value", Map.of("de", CHECK_OUT_DE, "en", CHECK_OUT_EN)),
                                        Map.of("label", Map.of("de", "Tresor", "en", "Safe"), "style", "TEXT",
                                                "value", Map.of("de", SECRET))),
                                "links", List.of("wlan", "transit")),
                        Map.of("id", "muell", "title", Map.of("de", "Müll", "en", "Waste"),
                                "lede", Map.of("de", "Im Hof"), "rows", List.of(), "links", List.of()))))
                .when().put("/api/manager/modules/info")
                .then().statusCode(200);
    }

    private void store(String key, int schemaVersion, String json) {
        QuarkusTransaction.requiringNew().run(() -> entityManager
                .createNativeQuery("insert into module_content (menu_item_key, schema_version, content)"
                        + " values (:key, :version, cast(:content as jsonb))")
                .setParameter("key", key)
                .setParameter("version", schemaVersion)
                .setParameter("content", json)
                .executeUpdate());
    }

    private ValidatableResponse content() {
        return given().header("Authorization", "Bearer " + deviceToken)
                .when().get("/api/guest/content")
                .then().statusCode(200);
    }

    private OffsetDateTime createActiveStay() {
        OffsetDateTime checkOut = OffsetDateTime.now().plusHours(3).withNano(0);
        given().header("Authorization", "Bearer " + ManagerFixtures.login())
                .contentType("application/json")
                .body(Map.of("roomId", roomId, "displayName", "Anna Schmidt",
                        "checkIn", OffsetDateTime.now().minusHours(1).toString(),
                        "checkOut", checkOut.toString(), "status", "BOOKED"))
                .when().post("/api/manager/stays")
                .then().statusCode(201);
        return checkOut;
    }

    private static String localized(OffsetDateTime checkOut, String languageTag) {
        Locale locale = Locale.forLanguageTag(languageTag);
        String date = DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM)
                .withLocale(locale).withZone(PROPERTY_TZ).format(checkOut.toInstant());
        String time = DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT)
                .withLocale(locale).withZone(PROPERTY_TZ).format(checkOut.toInstant());
        return date + ", " + time;
    }

    @Test
    void anOccupiedRoomGetsEveryTextResolvedPerOfferedLanguageInAuthoredOrder() {
        authorInfo();
        OffsetDateTime checkOut = createActiveStay();

        String body = content()
                .body(INFO + ".topics.id", equalTo(List.of("check-out", "muell")))
                .body(INFO + ".topics[0].rows.label.de", equalTo(List.of("Check-out", "Tresor")))
                .body(INFO + ".topics[0].rows.style", equalTo(List.of("FACT", "TEXT")))
                .body(INFO + ".topics[0].links", equalTo(List.of("wlan", "transit")))
                .body(INFO + ".topics[0].title.en", equalTo("Abreise"))
                // no English label authored: the main language stands in
                .body(INFO + ".topics[0].rows[0].label.en", equalTo("Check-out"))
                .body(INFO + ".topics[0].rows[0].value.de", equalTo(localized(checkOut, "de-DE") + " Uhr"))
                .body(INFO + ".topics[0].rows[0].value.en", equalTo(localized(checkOut, "en-GB")))
                .body(INFO + ".topics[0].rows[1].value.en", equalTo(SECRET))
                // an entry without a module carries none
                .body("menu.items.find { it.key == 'surroundings' }.module", nullValue())
                .extract().asString();

        assertFalse(body.contains("{stay.") || body.contains("{property."),
                "an occupied payload must carry no raw template: " + body);
    }

    @Test
    void aVacantRoomStillCarriesItsModulesAndTheStayTemplateStaysRaw() {
        authorInfo();

        content()
                .body("occupancy", equalTo("VACANT"))
                .body("home", nullValue())
                .body(INFO + ".topics[0].rows[1].value.de", equalTo(SECRET))
                .body(INFO + ".topics[0].rows[0].value.de", equalTo(CHECK_OUT_DE))
                .body(INFO + ".topics[0].rows[0].value.en", equalTo(CHECK_OUT_EN));
    }

    @Test
    void aDisabledSectionCarriesNeitherAnItemNorItsModuleContent() {
        authorInfo();
        QuarkusTransaction.requiringNew().run(() -> entityManager
                .createNativeQuery("insert into menu_item_config (menu_item_key, room_id, enabled)"
                        + " values ('info', null, false)")
                .executeUpdate());

        String body = content()
                .body("menu.items.key", not(hasItem("info")))
                .extract().asString();

        assertFalse(body.contains(SECRET), body);
    }

    @Test
    void aSectionWithNothingToShowCarriesNoModule() {
        content().body(INFO, nullValue());
        store("info", 2, "{\"topics\": []}");
        content().body(INFO, nullValue());
    }

    /** A content row no registered module claims is ignored. */
    @Test
    void contentUnderAKeyWithoutAModuleIsNotServed() {
        store("surroundings", 1, "{\"text\": \"" + SECRET + "\"}");

        String body = content()
                .body("menu.items.find { it.key == 'surroundings' }", notNullValue())
                .body("menu.items.find { it.key == 'surroundings' }.module", nullValue())
                .extract().asString();

        assertFalse(body.contains(SECRET), body);
    }

    @Test
    void contentThatDoesNotParseLeavesOnlyThatModuleOutAndLogsNoContent() {
        assertLeftOutAndLoggedWithoutContent(2, "{\"topics\": \"" + SECRET + "\"}");
    }

    @Test
    void contentOfAnotherSchemaVersionIsLeftOut() {
        assertLeftOutAndLoggedWithoutContent(1, "{\"rows\": [{\"label\": {\"de\": \"" + SECRET + "\"},"
                + " \"value\": {\"de\": \"x\"}}]}");
    }

    @Test
    void aModuleFailingToBuildItsViewIsLeftOut() {
        assertLeftOutAndLoggedWithoutContent(2, "{\"topics\": [null]}");
    }

    /** The section then shows its placeholder. */
    @Test
    void aCardIsThereAlsoWithoutReadableContent() {
        createActiveStay();
        chooseCards("('info', 'check-out')");

        for (String content : new String[] { null, "{\"topics\": \"unreadable\"}" }) {
            if (content != null) {
                store("info", 1, content);
            }
            content()
                    .body("home.actionCards.targetKey", equalTo(List.of("info")))
                    .body(INFO, nullValue());
        }
    }

    @Test
    void aCardOfAnInactiveSectionOrOneNoLongerOfferedIsLeftOutAlone() {
        createActiveStay();
        MenuFixtures.enableWlan(entityManager);
        chooseCards("('info', 'check-out')", "('info', 'retired')", "('wlan', 'guest-wifi')");
        content().body("home.actionCards.title.de", equalTo(List.of("Check-out", "Gäste-WLAN")));

        QuarkusTransaction.requiringNew().run(() -> entityManager
                .createNativeQuery("insert into menu_item_config (menu_item_key, room_id, enabled)"
                        + " values ('info', :roomId, false)")
                .setParameter("roomId", roomId)
                .executeUpdate());

        content().body("home.actionCards.targetKey", equalTo(List.of("wlan")));
    }

    /** Past the manager API, which refuses some of these states. */
    private void chooseCards(String... moduleAndCard) {
        QuarkusTransaction.requiringNew().run(() -> {
            for (int i = 0; i < moduleAndCard.length; i++) {
                entityManager.createNativeQuery("insert into action_card_config (sort_index, module_key, card_key)"
                        + " select " + i + ", * from (values " + moduleAndCard[i] + ") card")
                        .executeUpdate();
            }
        });
    }

    private void assertLeftOutAndLoggedWithoutContent(int schemaVersion, String json) {
        store("info", schemaVersion, json);
        LogSweep logs = new LogSweep();
        logs.start();
        try {
            content()
                    .body("menu.items.find { it.key == 'info' }", notNullValue())
                    .body(INFO, nullValue());
            List<LogRecord> records = logs.records();
            assertTrue(records.stream().anyMatch(record -> describe(record).contains("info")),
                    "the omission must be logged with the module's key");
            for (LogRecord record : records) {
                assertFalse(describe(record).contains(SECRET), describe(record));
                assertNull(record.getThrown(), "no exception, its message may quote the content");
            }
        } finally {
            logs.stop();
        }
    }

    private static String describe(LogRecord record) {
        return record.getMessage() + " " + Arrays.toString(record.getParameters());
    }
}
