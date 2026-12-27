package de.gxp.update.control;

import static io.restassured.RestAssured.given;
import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import de.gxp.api.model.UpdateCheckOutcome;
import de.gxp.audit.control.AuditControl;
import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.property.control.PropertyControl;
import de.gxp.update.ManifestServer;
import de.gxp.update.TestSigningKeys;
import de.gxp.update.entity.UpdateChannel;
import io.quarkus.test.common.QuarkusTestResource;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/**
 * The check sequence end to end against the suite's {@link ManifestServer}, with the row and the exchange
 * file inspected directly.
 */
@QuarkusTest
@QuarkusTestResource(ManifestServer.class)
class UpdateCheckTest {

    private static final Clock FIXED = Clock.fixed(Instant.parse("2026-09-01T10:00:00Z"), ZoneOffset.UTC);

    @Inject
    UpdateControl control;
    @Inject
    UpdateStateStore store;
    @Inject
    ExchangeFiles files;
    @Inject
    ManifestClient client;
    @Inject
    ManifestVerifier verifier;
    @Inject
    PropertyControl propertyControl;
    @Inject
    AuditControl auditControl;
    @Inject
    EntityManager entityManager;

    @BeforeEach
    @AfterEach
    void reset() throws IOException {
        UpdateTestSupport.reset(entityManager, control);
    }

    @Test
    void aSignedNewerManifestIsAvailableStoredRawAndScheduledForTheNextApplyTime() throws IOException {
        ManifestServer.serveFixture();
        control.useClock(FIXED);
        assertEquals(UpdateCheckOutcome.UPDATE_AVAILABLE, control.runCheck());

        UpdateChannel row = store.load();
        assertEquals("update-available", row.lastCheckOutcome);
        assertEquals(FIXED.instant(), row.lastCheckAt);
        assertEquals("1.0.1", row.availableVersion);
        assertEquals("ghcr.io/example/gxp-backend:1.0.1", row.availableArtifactRef);
        assertArrayEquals(ManifestServer.fixture("manifest.json"), row.availableManifest, "the verified bytes, never re-serialized");
        assertEquals(64, row.availableSignature.length);

        // 04:00 Europe/Berlin (the seeded property) on 2026-09-02 = 02:00Z; requestedAt = the fixed clock → the fixture, byte for byte
        assertArrayEquals(ManifestServer.fixture("desired-update.json"),
                Files.readAllBytes(UpdateTestSupport.EXCHANGE.resolve("desired-update.json")));
    }

    @Test
    void aManifestSignedWithAnotherKeyIsInvalidSignatureAndChangesNothing() throws Exception {
        byte[] manifest = ManifestServer.fixture("manifest.json");
        java.security.KeyPair other = java.security.KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        ManifestServer.serve(manifest, Base64.getEncoder().encode(TestSigningKeys.sign(manifest, other.getPrivate())));
        assertEquals(UpdateCheckOutcome.INVALID_SIGNATURE, control.runCheck());
        UpdateChannel row = store.load();
        assertEquals("invalid-signature", row.lastCheckOutcome);
        assertNull(row.availableVersion);
        assertNull(row.availableManifest);
        assertFalse(Files.exists(UpdateTestSupport.EXCHANGE.resolve("desired-update.json")));
    }

    @Test
    void verificationPrecedesParsingSoGarbageWithABadSignatureIsInvalidSignatureNotMalformed() {
        ManifestServer.serve("{not json".getBytes(StandardCharsets.UTF_8), "AAAA".getBytes(StandardCharsets.US_ASCII));
        assertEquals(UpdateCheckOutcome.INVALID_SIGNATURE, control.runCheck());
        // and a VALIDLY signed garbage body is what MALFORMED means
        byte[] garbage = "{not json".getBytes(StandardCharsets.UTF_8);
        ManifestServer.serve(garbage, Base64.getEncoder().encode(TestSigningKeys.sign(garbage)));
        assertEquals(UpdateCheckOutcome.MALFORMED, control.runCheck());
    }

    @Test
    void aSignedManifestAtOrBelowTheRunningVersionIsNoUpdateAndClearsAnEarlierAvailable() throws IOException {
        ManifestServer.serveFixture();
        assertEquals(UpdateCheckOutcome.UPDATE_AVAILABLE, control.runCheck());
        assertTrue(Files.exists(UpdateTestSupport.EXCHANGE.resolve("desired-update.json")));
        byte[] same = new String(ManifestServer.fixture("manifest.json"), StandardCharsets.UTF_8)
                .replace("\"1.0.1\"", "\"1.0.0-SNAPSHOT\"").replace(":1.0.1\"", ":1.0.0-SNAPSHOT\"").getBytes(StandardCharsets.UTF_8);
        ManifestServer.serve(same, Base64.getEncoder().encode(TestSigningKeys.sign(same)));
        assertEquals(UpdateCheckOutcome.NO_UPDATE, control.runCheck(), "equal version, validly signed");
        assertNull(store.load().availableVersion, "an update that stops being offered stops being available");
        assertFalse(Files.exists(UpdateTestSupport.EXCHANGE.resolve("desired-update.json")), "and its desired file is gone");
    }

    @Test
    void anUnsetBaseUrlIsNotConfiguredWithoutARequest() {
        int before = ManifestServer.hits();
        control.useBaseUrl(null, true);
        assertEquals(UpdateCheckOutcome.NOT_CONFIGURED, control.runCheck());
        assertEquals("not-configured", store.load().lastCheckOutcome);
        assertEquals(before, ManifestServer.hits());
    }

    @Test
    void plainHttpOutsideATestProfileIsInsecureBaseUrlWithoutARequest() {
        int before = ManifestServer.hits();
        control.useBaseUrl(ManifestServer.url(), false);
        assertEquals(UpdateCheckOutcome.INSECURE_BASE_URL, control.runCheck());
        assertEquals(before, ManifestServer.hits());
    }

    @Test
    void aMissingManifestIsHttpError() {
        ManifestServer.serveNothing();
        assertEquals(UpdateCheckOutcome.HTTP_ERROR, control.runCheck());
    }

    @Test
    void aClosedPortIsUnreachableFast() throws Exception {
        int closedPort;
        try (ServerSocket socket = new ServerSocket(0, 1, java.net.InetAddress.getLoopbackAddress())) {
            closedPort = socket.getLocalPort();
        }
        control.useBaseUrl("http://127.0.0.1:" + closedPort, true);
        Instant start = Instant.now();
        assertEquals(UpdateCheckOutcome.UNREACHABLE, control.runCheck());
        assertTrue(Duration.between(start, Instant.now()).compareTo(Duration.ofSeconds(5)) < 0);
        assertEquals("unreachable", store.load().lastCheckOutcome);
    }

    /**
     * The core runs without internet: a check that is
     * genuinely IN FLIGHT — the listener accepts and never answers, so the
     * client sits on its 10 s request timeout — leaves the guest and manager
     * surfaces answering, and the check ends within the tick budget.
     */
    @Test
    void anInFlightCheckAgainstAListenerThatNeverAnswersLeavesGuestAndManagerRequestsUntouched() throws Exception {
        ServerSocket listener = new ServerSocket(0, 5, java.net.InetAddress.getLoopbackAddress());
        java.util.List<java.net.Socket> held = java.util.Collections.synchronizedList(new java.util.ArrayList<>());
        Thread acceptor = new Thread(() -> {
            try {
                while (true) {
                    held.add(listener.accept()); // accepted, then never read, never answered
                }
            } catch (IOException closed) {
                // the listener was closed at the end of the test
            }
        }, "never-answers");
        acceptor.setDaemon(true);
        acceptor.start();
        control.useBaseUrl("http://127.0.0.1:" + listener.getLocalPort(), true);
        String adminToken = ManagerFixtures.login();
        int roomId = given().header("Authorization", "Bearer " + adminToken).contentType("application/json")
                .body(Map.of("code", "T10-upd", "displayName", "Update"))
                .when().post("/api/manager/rooms").then().statusCode(201).extract().path("id");
        String deviceToken = DeviceFixtures.seedDevice(entityManager, roomId, "Update-Kiosk");
        try {
            Instant start = Instant.now();
            CompletableFuture<UpdateCheckOutcome> check = CompletableFuture.supplyAsync(control::runCheck);
            given().header("Authorization", "Bearer " + deviceToken).when().get("/api/guest/content").then().statusCode(200);
            given().header("Authorization", "Bearer " + adminToken).when().get("/api/manager/property").then().statusCode(200);
            assertFalse(check.isDone(), "the check must still be in flight while the kiosk and the manager were served");
            assertEquals(UpdateCheckOutcome.UNREACHABLE, check.get());
            Duration took = Duration.between(start, Instant.now());
            assertTrue(took.compareTo(Duration.ofSeconds(15)) < 0, "took " + took);
            assertTrue(took.compareTo(Duration.ofSeconds(9)) > 0, "the request timeout, not a refused connection, ended it: " + took);
            assertEquals("unreachable", store.load().lastCheckOutcome);
        } finally {
            listener.close();
            for (java.net.Socket socket : held) {
                socket.close();
            }
            DeviceFixtures.deleteDevice(entityManager, deviceToken);
            given().header("Authorization", "Bearer " + adminToken).when().delete("/api/manager/rooms/" + roomId).then().statusCode(204);
        }
    }

    /** At most 15 s per check: the manifest and the .sig fetch share ONE budget — 8 s + 30 s of dripping ends at 15 s, not 23. */
    @Test
    void aServerThatDripsBothFilesCostsOneBudgetNotTwo() {
        ManifestServer.serveDripping(8, 30);
        Instant start = Instant.now();
        assertEquals(UpdateCheckOutcome.UNREACHABLE, control.runCheck());
        Duration took = Duration.between(start, Instant.now());
        assertTrue(took.compareTo(Duration.ofSeconds(14)) > 0, "took " + took);
        assertTrue(took.compareTo(Duration.ofSeconds(20)) < 0, "one budget across both fetches: " + took);
        assertEquals("unreachable", store.load().lastCheckOutcome);
    }

    // ------------------------------------------------------------ the two-key trust set

    @Test
    void aManifestSignedByTheDormantSecondKeyVerifies() throws IOException {
        byte[] manifest = ManifestServer.fixture("manifest.json");
        ManifestServer.serve(manifest, Base64.getEncoder().encode(TestSigningKeys.sign(manifest, TestSigningKeys.privateKey2())));
        assertEquals(UpdateCheckOutcome.UPDATE_AVAILABLE, control.runCheck());
        assertEquals("1.0.1", store.load().availableVersion);
    }

    @Test
    void aManifestWithNewKeysIsOfferedButTheAppKeepsTrustingTheKeysInTheImage() throws IOException {
        ManifestServer.serve(ManifestServer.fixture("manifest-rotation.json"), ManifestServer.fixture("manifest-rotation.json.sig"));
        assertEquals(UpdateCheckOutcome.UPDATE_AVAILABLE, control.runCheck());
        assertEquals("1.0.2", store.load().availableVersion);

        ManifestServer.serveFixture(); // signed by key 1, which the rotation above retires
        assertEquals(UpdateCheckOutcome.UPDATE_AVAILABLE, control.runCheck());
        assertEquals("1.0.1", store.load().availableVersion);
    }

    // ------------------------------------------------------------ channel and keys

    /** A stolen int key must not reach a customer's box, whatever the manifest says about itself. */
    @Test
    void aManifestSignedWithTheIntKeyIsRefusedOnStableEvenIfItSaysStable() throws IOException {
        String intKeys = TestSigningKeys.PUBLIC_RESOURCE;
        String stableKeys = TestSigningKeys.PUBLIC_RESOURCE_2;
        byte[] manifest = ManifestServer.fixture("manifest.json");
        assertTrue(new String(manifest, StandardCharsets.UTF_8).contains("\"channel\": \"stable\""));
        ManifestServer.serve(manifest, Base64.getEncoder().encode(TestSigningKeys.sign(manifest, TestSigningKeys.privateKey())));

        assertEquals(UpdateCheckOutcome.INVALID_SIGNATURE, box("stable", stableKeys).runCheck());
        assertNull(store.load().availableVersion);
        assertEquals(UpdateCheckOutcome.UPDATE_AVAILABLE, box("stable", intKeys).runCheck(), "only the key made the difference");
    }

    @Test
    void onlyIntAndStableStart() {
        for (String channel : List.of("int", "stable")) {
            assertDoesNotThrow(() -> box(channel, TestSigningKeys.PUBLIC_SET_RESOURCE).onStart(null));
        }
        for (String channel : List.of("beta", "INT", "stable ", "")) {
            assertThrows(IllegalStateException.class, () -> box(channel, TestSigningKeys.PUBLIC_SET_RESOURCE).onStart(null), channel);
        }
    }

    private UpdateControl box(String channel, String keyResource) {
        return new UpdateControl(store, files, client, verifier, new SigningKeyLoader(keyResource),
                propertyControl, auditControl, "1.0.0", Optional.of(ManifestServer.url()), channel, 0, true);
    }

    @Test
    void withoutKeysInTheImageUpdatesAreOffAndNoRequestIsMade() {
        UpdateControl withoutKeys = box("stable", "update/does-not-exist.pem");
        int before = ManifestServer.hits();
        assertEquals(UpdateCheckOutcome.NO_TRUSTED_KEYS, withoutKeys.runCheck());
        assertFalse(withoutKeys.status().getConfigured());
        assertEquals(before, ManifestServer.hits());
    }
}
