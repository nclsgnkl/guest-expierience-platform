package de.gxp.update;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.Closeable;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.sun.net.httpserver.HttpServer;

import de.gxp.infrastructure.testsupport.LogSweep;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.update.control.UpdateControl;
import de.gxp.update.control.UpdateTestSupport;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.common.QuarkusTestResource;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.response.ValidatableResponse;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/**
 * The four manager operations over HTTP, their audit rows and the exchange file they leave behind.
 * Arranges the row with native SQL (the store is a {@code .control} internal)
 * and serves the shared fixture from the suite's {@link ManifestServer}.
 */
@QuarkusTest
@QuarkusTestResource(ManifestServer.class)
class UpdateApiTest {

    private static final Path EXCHANGE = Path.of("target/update-exchange");

    @Inject
    EntityManager entityManager;
    @Inject
    UpdateControl updates;

    private String token;
    private long auditMark;

    @BeforeEach
    void arrange() throws IOException {
        resetRowAndFiles();
        ManifestServer.serveNothing();
        UpdateTestSupport.useToken(null);
        token = ManagerFixtures.login();
        auditMark = maxAuditId();
    }

    @AfterEach
    void cleanUp() throws IOException {
        UpdateTestSupport.useClock(Clock.systemUTC());
        UpdateTestSupport.useToken(null);
        ManifestServer.serveNothing();
        resetRowAndFiles();
        long mark = auditMark;
        QuarkusTransaction.requiringNew().run(() -> entityManager
                .createNativeQuery("delete from audit_entry where id > :mark").setParameter("mark", mark).executeUpdate());
    }

    private void resetRowAndFiles() throws IOException {
        QuarkusTransaction.requiringNew().run(() -> entityManager.createNativeQuery(
                "update update_channel set auto_update_enabled = true, apply_at = '04:00', last_check_at = null,"
                        + " last_check_outcome = 'never-checked', available_version = null, available_artifact_ref = null,"
                        + " available_sha256 = null, available_published_at = null, available_manifest = null,"
                        + " available_signature = null, manual_requested_version = null, manual_requested_at = null,"
                        + " updated_at = now()").executeUpdate());
        Files.createDirectories(EXCHANGE);
        Files.deleteIfExists(EXCHANGE.resolve("desired-update.json"));
        Files.deleteIfExists(EXCHANGE.resolve("state.json"));
    }

    @Test
    void anonymousIs401OnAllFour() {
        given().when().get("/api/manager/updates").then().statusCode(401);
        given().contentType("application/json").body(Map.of("autoUpdateEnabled", true, "applyAt", "04:00"))
                .when().put("/api/manager/updates/settings").then().statusCode(401);
        given().when().post("/api/manager/updates/apply").then().statusCode(401);
        given().when().post("/api/manager/updates/check").then().statusCode(401);
    }

    @Test
    void theStatusCarriesTheDefaultsTheConfigurationAndNoRawBytes() {
        String body = given().header("Authorization", "Bearer " + token)
                .when().get("/api/manager/updates").then().statusCode(200)
                .body("currentVersion", equalTo("1.0.0-SNAPSHOT"))
                .body("channel", equalTo("stable"))
                .body("configured", equalTo(true))
                .body("autoUpdateEnabled", equalTo(true))
                .body("applyAt", equalTo("04:00"))
                .body("timezone", equalTo("Europe/Berlin"))
                .body("lastCheckOutcome", equalTo("never-checked"))
                .body("lastCheckAt", nullValue())
                .body("available", nullValue())
                .body("scheduledFor", nullValue())
                .body("updater", nullValue())
                .extract().asString();
        assertFalse(body.contains("manifest") || body.contains("signature"), "no raw manifest/signature field");
    }

    @Test
    void settingsAreValidatedByTheContractAndAuditedPerChangedField() {
        for (String bad : List.of("4:00", "24:00", "04:60", "")) {
            given().header("Authorization", "Bearer " + token).contentType("application/json")
                    .body(Map.of("autoUpdateEnabled", true, "applyAt", bad))
                    .when().put("/api/manager/updates/settings").then().statusCode(400);
        }
        assertEquals(0, auditShapes().size(), "a refused write leaves no row");

        given().header("Authorization", "Bearer " + token).contentType("application/json")
                .body(Map.of("autoUpdateEnabled", false, "applyAt", "23:30"))
                .when().put("/api/manager/updates/settings").then().statusCode(200)
                .body("autoUpdateEnabled", equalTo(false))
                .body("applyAt", equalTo("23:30"));
        assertEquals(List.of("update update-settings 1 applyAt", "update update-settings 1 autoUpdateEnabled"), auditShapes());

        // unchanged values → one field-less row (the AuditControl.record contract, same as PropertyControl#update)
        given().header("Authorization", "Bearer " + token).contentType("application/json")
                .body(Map.of("autoUpdateEnabled", false, "applyAt", "23:30"))
                .when().put("/api/manager/updates/settings").then().statusCode(200);
        assertEquals(List.of("update update-settings 1 applyAt", "update update-settings 1 autoUpdateEnabled",
                "update update-settings 1"), auditShapes());
    }

    @Test
    void applyWithNothingAvailableIsAConflictAndLeavesNoRow() {
        given().header("Authorization", "Bearer " + token)
                .when().post("/api/manager/updates/apply").then().statusCode(409)
                .body("code", equalTo("no-update-available"));
        assertTrue(auditShapes().isEmpty());
    }

    @Test
    void checkThenApplyWritesTheManualFileAtOnceAndAuditsBoth() throws IOException {
        ManifestServer.serveFixture();
        Instant before = Instant.now().minusSeconds(1);
        given().header("Authorization", "Bearer " + token)
                .when().post("/api/manager/updates/check").then().statusCode(200)
                .body("lastCheckOutcome", equalTo("update-available"))
                .body("available.version", equalTo("1.0.1"))
                .body("available.artifactRef", equalTo("ghcr.io/example/gxp-backend:1.0.1"))
                .body("available.publishedAt", equalTo("2026-09-01T10:00:00Z"));
        assertEquals(List.of("update-check update null"), auditShapes());
        String automatic = Files.readString(EXCHANGE.resolve("desired-update.json"));
        assertTrue(automatic.contains("\"requestedBy\": \"auto\""));

        given().header("Authorization", "Bearer " + token)
                .when().post("/api/manager/updates/apply").then().statusCode(202)
                .body("available.version", equalTo("1.0.1"));
        assertEquals(List.of("update-check update null", "update-apply update 1.0.1"), auditShapes());
        String manual = Files.readString(EXCHANGE.resolve("desired-update.json"), StandardCharsets.UTF_8);
        assertTrue(manual.contains("\"requestedBy\": \"manual\""), manual);
        Instant applyNotBefore = Instant.parse(manual.replaceAll("(?s).*\"applyNotBefore\": \"([^\"]+)\".*", "$1"));
        assertTrue(applyNotBefore.isAfter(before) && applyNotBefore.isBefore(Instant.now().plus(Duration.ofSeconds(2))),
                "apply-not-before = now for a manual request: " + applyNotBefore);
        given().header("Authorization", "Bearer " + token)
                .when().get("/api/manager/updates").then().statusCode(200)
                .body("scheduledFor", equalTo(applyNotBefore.toString().replace(".000", "")));
    }

    @Test
    void disabledAutomaticUpdatesStillReportTheAvailableUpdateButScheduleNothing() throws IOException {
        ManifestServer.serveFixture();
        given().header("Authorization", "Bearer " + token).contentType("application/json")
                .body(Map.of("autoUpdateEnabled", false, "applyAt", "04:00"))
                .when().put("/api/manager/updates/settings").then().statusCode(200);
        given().header("Authorization", "Bearer " + token)
                .when().post("/api/manager/updates/check").then().statusCode(200)
                .body("autoUpdateEnabled", equalTo(false))
                .body("available.version", equalTo("1.0.1"))
                .body("scheduledFor", nullValue());
        assertFalse(Files.exists(EXCHANGE.resolve("desired-update.json")));
    }

    @Test
    void settingsAndCheckAnswerNormallyWhenTheExchangeDirectoryCannotBeWritten() throws IOException {
        ManifestServer.serveFixture();
        LogSweep log = new LogSweep();
        log.start();
        try (Closeable unwritable = UpdateTestSupport.unwritableExchange()) {
            given().header("Authorization", "Bearer " + token)
                    .when().post("/api/manager/updates/check").then().statusCode(200)
                    .body("lastCheckOutcome", equalTo("update-available"))
                    .body("available.version", equalTo("1.0.1"));
            given().header("Authorization", "Bearer " + token).contentType("application/json")
                    .body(Map.of("autoUpdateEnabled", true, "applyAt", "23:30"))
                    .when().put("/api/manager/updates/settings").then().statusCode(200)
                    .body("applyAt", equalTo("23:30"));
        } finally {
            log.stop();
        }
        assertEquals(List.of("update-check update null", "update update-settings 1 applyAt"), auditShapes());
        assertEquals(2, log.fullText().split("Update reconcile failed", -1).length - 1, log.fullText());
    }

    @Test
    void settingsFailWhileAnOlderRequestCannotBeReplacedButAreSavedAndCorrectTheFileLater() throws IOException {
        ManifestServer.serveFixture();
        check("update-available");
        Path desired = EXCHANGE.resolve("desired-update.json");
        String old = Files.readString(desired);
        try (Closeable readOnly = UpdateTestSupport.readOnlyExchange()) {
            putSettings(true, "23:30").statusCode(500);
            assertStoredSettings(true, "23:30");
            putSettings(false, "23:30").statusCode(500);
            assertStoredSettings(false, "23:30");
            assertEquals(old, Files.readString(desired));
        }
        assertEquals(List.of("update-check update null", "update update-settings 1 applyAt",
                "update update-settings 1 autoUpdateEnabled"), auditShapes());

        updates.reconcileDesiredUpdate();
        assertFalse(Files.exists(desired), "the scheduler's next run removes it");
    }

    @Test
    void settingsAnswerNormallyInAReadOnlyDirectoryWithoutAnOlderRequest() throws IOException {
        ManifestServer.serveFixture();
        try (Closeable readOnly = UpdateTestSupport.readOnlyExchange()) {
            check("update-available");
            putSettings(true, "23:30").statusCode(200).body("applyAt", equalTo("23:30"));
            putSettings(false, "23:30").statusCode(200).body("autoUpdateEnabled", equalTo(false));
        }
        assertFalse(Files.exists(EXCHANGE.resolve("desired-update.json")));
    }

    private ValidatableResponse putSettings(boolean autoUpdateEnabled, String applyAt) {
        return given().header("Authorization", "Bearer " + token).contentType("application/json")
                .body(Map.of("autoUpdateEnabled", autoUpdateEnabled, "applyAt", applyAt))
                .when().put("/api/manager/updates/settings").then();
    }

    private void assertStoredSettings(boolean autoUpdateEnabled, String applyAt) {
        given().header("Authorization", "Bearer " + token)
                .when().get("/api/manager/updates").then().statusCode(200)
                .body("autoUpdateEnabled", equalTo(autoUpdateEnabled))
                .body("applyAt", equalTo(applyAt));
    }

    @Test
    void applyFailsWhenTheRequestCannotReachTheUpdater() throws IOException {
        ManifestServer.serveFixture();
        check("update-available");
        try (Closeable unwritable = UpdateTestSupport.unwritableExchange()) {
            given().header("Authorization", "Bearer " + token)
                    .when().post("/api/manager/updates/apply").then().statusCode(500);
        }
        assertTrue(Files.readString(EXCHANGE.resolve("desired-update.json")).contains("\"requestedBy\": \"auto\""));
        assertEquals(List.of("update-check update null", "update-apply update 1.0.1"), auditShapes());
    }

    @Test
    void aCheckThatFailsIsAuditedAllTheSame() {
        UpdateTestSupport.useClock(new Clock() {
            @Override
            public Instant instant() {
                throw new IllegalStateException("no outcome can be recorded");
            }

            @Override
            public ZoneId getZone() {
                return ZoneOffset.UTC;
            }

            @Override
            public Clock withZone(ZoneId zone) {
                return this;
            }
        });
        given().header("Authorization", "Bearer " + token)
                .when().post("/api/manager/updates/check").then().statusCode(500);
        assertEquals(List.of("update-check update null"), auditShapes());
    }

    @Test
    void theUpdaterStateIsRenderedWhenPresent() throws IOException {
        Files.copy(ManifestServer.fixtures().resolve("state-rolled-back.json"), EXCHANGE.resolve("state.json"));
        given().header("Authorization", "Bearer " + token)
                .when().get("/api/manager/updates").then().statusCode(200)
                .body("updater.outcome", equalTo("rolled-back"))
                .body("updater.rolledBack", equalTo(true))
                .body("updater.message", equalTo("health-timeout"))
                .body("updater.attemptedVersion", equalTo("1.0.1"));
    }

    @Test
    void theAccessTokenShowsUpInNoAnswerNoLogAndNoAuditEntry() throws IOException {
        String marker = "API-MARKER";
        String accessToken = "github_pat_" + marker;
        AtomicInteger leaked = new AtomicInteger();
        HttpServer elsewhere = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        elsewhere.createContext("/", exchange -> {
            leaked.incrementAndGet();
            exchange.close();
        });
        elsewhere.start();
        LogSweep log = new LogSweep(List.of(""));
        StringBuilder answers = new StringBuilder();
        log.start();
        try {
            UpdateTestSupport.useToken(accessToken);
            ManifestServer.serveFixture();
            answers.append(check("update-available"));
            assertEquals("Bearer " + accessToken, ManifestServer.seenAuthorization());

            ManifestServer.refuse(401, Map.of());
            answers.append(check("token-rejected"));
            ManifestServer.refuse(403, Map.of());
            answers.append(check("token-rejected"));
            ManifestServer.refuse(403, Map.of("X-RateLimit-Remaining", "0"));
            answers.append(check("http-error"));
            ManifestServer.refuse(302, Map.of("Location", "http://127.0.0.1:" + elsewhere.getAddress().getPort() + "/"));
            answers.append(check("http-error"));
            assertEquals(0, leaked.get(), "a redirect is not followed");

            UpdateTestSupport.useToken(marker + "\n" + marker); // the JDK refuses it with a message that quotes it
            answers.append(check("unreachable"));
        } finally {
            log.stop();
            elsewhere.stop(0);
        }
        assertFalse(answers.toString().contains(marker));
        assertTrue(log.fullText().contains("Update check failed: token-rejected"), "the log was captured");
        assertFalse(log.fullText().contains(marker));
        assertEquals(6, auditShapes().size());
        assertFalse(rowsOf("audit_entry").contains(marker));
        assertFalse(rowsOf("update_channel").contains(marker));
    }

    // ------------------------------------------------------------ helpers

    /** Checks now and returns that answer and the status read afterwards. */
    private String check(String outcome) {
        String checked = given().header("Authorization", "Bearer " + token)
                .when().post("/api/manager/updates/check").then().statusCode(200)
                .body("lastCheckOutcome", equalTo(outcome)).extract().asString();
        return checked + given().header("Authorization", "Bearer " + token)
                .when().get("/api/manager/updates").then().statusCode(200).extract().asString();
    }

    private String rowsOf(String table) {
        return entityManager.createNativeQuery("select cast(t as text) from " + table + " t").getResultList().toString();
    }

    private long maxAuditId() {
        return ((Number) entityManager.createNativeQuery("select coalesce(max(id), 0) from audit_entry").getSingleResult()).longValue();
    }

    /** {@code "<action> <entity> <entityId>[ <field>]"} since the mark, oldest first; every row by the admin. */
    @SuppressWarnings("unchecked")
    private List<String> auditShapes() {
        List<Object[]> rows = entityManager.createNativeQuery("select actor, action, entity, entity_id, field"
                + " from audit_entry where id > :mark order by id").setParameter("mark", auditMark).getResultList();
        List<String> shapes = new ArrayList<>();
        for (Object[] row : rows) {
            assertEquals("admin", row[0]);
            shapes.add(row[1] + " " + row[2] + " " + row[3] + (row[4] == null ? "" : " " + row[4]));
        }
        return shapes;
    }
}
