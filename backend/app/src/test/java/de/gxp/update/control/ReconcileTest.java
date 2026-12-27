package de.gxp.update.control;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalTime;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.List;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import de.gxp.api.model.UpdateCheckOutcome;
import de.gxp.update.ManifestServer;
import de.gxp.update.TestSigningKeys;
import io.quarkus.test.common.QuarkusTestResource;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.ws.rs.WebApplicationException;

/** The reconcile algorithm against a planted row, state and clock. */
@QuarkusTest
@QuarkusTestResource(ManifestServer.class)
class ReconcileTest {

    private static final Instant T0 = Instant.parse("2026-09-01T10:00:00Z");
    private static final Path DESIRED = UpdateTestSupport.EXCHANGE.resolve("desired-update.json");

    @Inject
    UpdateControl control;
    @Inject
    UpdateStateStore store;
    @Inject
    EntityManager entityManager;

    @BeforeEach
    @AfterEach
    void reset() throws IOException {
        UpdateTestSupport.reset(entityManager, control);
    }

    /** The fixture's manifest stored as "available", exactly as a successful check would leave it. */
    private void available() throws IOException {
        byte[] manifest = ManifestServer.fixture("manifest.json");
        byte[] signature = Base64.getDecoder().decode(new String(ManifestServer.fixture("manifest.json.sig")).strip());
        store.recordCheck(UpdateCheckOutcome.UPDATE_AVAILABLE, new ManifestParser().parse(manifest), manifest, signature, T0);
    }

    /** The same for a box on int, at T0. */
    private UpdateControl availableOnInt() throws IOException {
        byte[] manifest = UpdateTestSupport.manifest("int", "1.0.1");
        store.recordCheck(UpdateCheckOutcome.UPDATE_AVAILABLE, new ManifestParser().parse(manifest), manifest,
                TestSigningKeys.sign(manifest), T0);
        UpdateControl box = UpdateTestSupport.box("int", TestSigningKeys.PUBLIC_SET_RESOURCE);
        at(box, T0);
        return box;
    }

    private void at(Instant instant) {
        at(control, instant);
    }

    private static void at(UpdateControl box, Instant instant) {
        box.useClock(Clock.fixed(instant, ZoneOffset.UTC));
    }

    private ExchangeFiles.DesiredUpdate desired() {
        return new ExchangeFiles(UpdateTestSupport.EXCHANGE).readDesired().orElseThrow();
    }

    @Test
    void anAvailableUpdateIsScheduledOnceAndTheSameWindowKeepsItsRequestedAt() throws IOException {
        available();
        at(T0);
        control.reconcileDesiredUpdate();
        assertArrayEquals(ManifestServer.fixture("desired-update.json"), Files.readAllBytes(DESIRED));
        at(T0.plusSeconds(3600)); // an hour later, same window
        control.reconcileDesiredUpdate();
        assertArrayEquals(ManifestServer.fixture("desired-update.json"), Files.readAllBytes(DESIRED), "requestedAt stays stable");
        at(Instant.parse("2026-09-02T02:30:00Z")); // inside the open window: the updater may still act
        control.reconcileDesiredUpdate();
        assertArrayEquals(ManifestServer.fixture("desired-update.json"), Files.readAllBytes(DESIRED));
    }

    @Test
    void aWindowThatPassedUnappliedMovesToTheNextOccurrenceWithANewRequestedAt() throws IOException {
        available();
        at(T0);
        control.reconcileDesiredUpdate();
        at(Instant.parse("2026-09-02T05:00:00Z")); // 02:00Z + 2 h passed, the box was off
        control.reconcileDesiredUpdate();
        ExchangeFiles.DesiredUpdate moved = desired();
        assertEquals(Instant.parse("2026-09-03T02:00:00Z"), moved.applyNotBefore());
        assertEquals(Instant.parse("2026-09-02T05:00:00Z"), moved.requestedAt(), "a new request for the updater's replay guard");
        assertEquals("auto", moved.requestedBy());
    }

    @Test
    void aChangedApplyTimeMovesAFutureWindow() throws IOException {
        available();
        at(T0);
        control.reconcileDesiredUpdate();
        store.saveSettings(true, LocalTime.of(6, 30), T0);
        control.reconcileDesiredUpdate();
        assertEquals(Instant.parse("2026-09-02T04:30:00Z"), desired().applyNotBefore(), "06:30 Europe/Berlin (CEST)");
    }

    @Test
    void theHoldRuleDropsAVersionTheUpdaterAlreadyAttempted() throws IOException {
        available();
        at(T0);
        control.reconcileDesiredUpdate();
        assertTrue(Files.exists(DESIRED));
        UpdateTestSupport.plantState("state-rolled-back.json"); // attemptedVersion 1.0.1
        control.reconcileDesiredUpdate();
        assertFalse(Files.exists(DESIRED), "one automatic attempt per version");
    }

    @Test
    void disabledAutoUpdateRemovesTheFileUnlessAManualRequestIsPending() throws IOException {
        available();
        at(T0);
        control.reconcileDesiredUpdate();
        store.saveSettings(false, LocalTime.of(4, 0), T0);
        control.reconcileDesiredUpdate();
        assertFalse(Files.exists(DESIRED));
        assertEquals("1.0.1", store.load().availableVersion, "disabled still reports available");

        Instant manualAt = Instant.parse("2026-09-01T12:34:56Z");
        store.recordManualRequest("1.0.1", manualAt);
        at(manualAt);
        control.reconcileDesiredUpdate();
        ExchangeFiles.DesiredUpdate manual = desired();
        assertEquals("manual", manual.requestedBy());
        assertEquals(manualAt, manual.applyNotBefore(), "apply-not-before = now for a manual request");
        assertEquals(manualAt, manual.requestedAt());
    }

    @Test
    void aManualRequestTheUpdaterAlreadyHandledIsNoLongerPendingEvenAfterAFailure() throws IOException {
        available();
        Instant manualAt = Instant.parse("2026-09-01T10:00:00Z"); // == the fixture state's lastRequestedAt
        store.recordManualRequest("1.0.1", manualAt);
        store.saveSettings(false, LocalTime.of(4, 0), T0);
        UpdateTestSupport.plantState("state-rolled-back.json");
        control.reconcileDesiredUpdate();
        assertFalse(Files.exists(DESIRED), "handled (lastRequestedAt == manualRequestedAt) → not pending; auto disabled → no file");

        store.recordManualRequest("1.0.1", manualAt.plusSeconds(60)); // the manager clicks again: a retry is manual only
        control.reconcileDesiredUpdate();
        assertEquals("manual", desired().requestedBy());
    }

    /** A manual request recorded at sub-second precision is still "handled" by a state whose lastRequestedAt is its whole second. */
    @Test
    void aSubSecondManualRequestIsHandledByItsWholeSecondCopy() throws IOException {
        available();
        store.recordManualRequest("1.0.1", Instant.parse("2026-09-01T10:00:00.250Z"));
        assertEquals(Instant.parse("2026-09-01T10:00:00Z"), store.load().manualRequestedAt, "stored at second precision");
        store.saveSettings(false, LocalTime.of(4, 0), T0);
        UpdateTestSupport.plantState("state-rolled-back.json"); // lastRequestedAt 2026-09-01T10:00:00Z
        control.reconcileDesiredUpdate();
        assertFalse(Files.exists(DESIRED), "handled, not pending forever");
    }

    /** A spring-forward gap — 02:30 does not exist on 2027-03-28 in Europe/Berlin; the JDK shifts it forward once (03:30 CEST = 01:30Z). */
    @Test
    void anApplyTimeInsideASpringForwardGapIsShiftedForwardOnce() throws IOException {
        available();
        store.saveSettings(true, LocalTime.of(2, 30), T0);
        at(Instant.parse("2027-03-28T00:10:00Z")); // 01:10 CET, before the gap
        control.reconcileDesiredUpdate();
        assertEquals(Instant.parse("2027-03-28T01:30:00Z"), desired().applyNotBefore());
    }

    /** A fall-back overlap — at 02:45 CEST (00:45Z) on 2026-10-25 the first 02:30 has passed; the second pass is skipped, the next day's 02:30 CET (01:30Z) is chosen. */
    @Test
    void anApplyTimeInsideAFallBackOverlapDoesNotFireTwice() throws IOException {
        available();
        store.saveSettings(true, LocalTime.of(2, 30), T0);
        at(Instant.parse("2026-10-25T00:45:00Z")); // 02:45 CEST, the first pass of 02:30 is over
        control.reconcileDesiredUpdate();
        assertEquals(Instant.parse("2026-10-26T01:30:00Z"), desired().applyNotBefore());
    }

    // ------------------------------------------------------------ after an attempt

    @Test
    void aFailureBeforeTheSwapIsTriedAgainTheNextNight() throws IOException {
        available();
        for (String outcome : List.of("pull-failed", "disk-full", "backup-failed", "interrupted")) {
            Files.deleteIfExists(DESIRED);
            Files.deleteIfExists(UpdateTestSupport.EXCHANGE.resolve("state.json"));
            at(T0);
            control.reconcileDesiredUpdate();
            Instant failedAt = Instant.parse("2026-09-02T02:10:00Z");
            UpdateTestSupport.plantState(outcome, "1.0.1", desired().requestedAt(), failedAt, null);
            at(failedAt.plusSeconds(300));
            control.reconcileDesiredUpdate();
            assertEquals(Instant.parse("2026-09-03T02:00:00Z"), desired().applyNotBefore(), outcome);
            assertEquals(failedAt.plusSeconds(300), desired().requestedAt(), "a new request: " + outcome);
            at(Instant.parse("2026-09-03T02:01:00Z"));
            control.reconcileDesiredUpdate();
            assertEquals(failedAt.plusSeconds(300), desired().requestedAt(), "the same one until the updater acts: " + outcome);
        }
    }

    @Test
    void everyOtherOutcomeIsNotTriedAgain() throws IOException {
        available();
        at(T0);
        for (String outcome : List.of("rolled-back", "rolled-back-with-restore", "rollback-failed", "in-progress", "applied",
                "invalid-signature", "artifact-mismatch", "downgrade-refused", "a-code-of-a-newer-updater")) {
            UpdateTestSupport.plantState(outcome, "1.0.1", T0.minusSeconds(60), T0.minusSeconds(86_400), null);
            control.reconcileDesiredUpdate();
            assertFalse(Files.exists(DESIRED), outcome);
        }
    }

    @Test
    void intTriesAgainAfterFifteenMinutes() throws IOException {
        UpdateControl box = availableOnInt();
        box.reconcileDesiredUpdate();
        assertEquals(T0, desired().requestedAt());
        assertEquals(T0, desired().applyNotBefore(), "at once, not at night");

        Instant failedAt = T0.plusSeconds(40);
        UpdateTestSupport.plantState("pull-failed", "1.0.1", T0, failedAt, null);
        at(box, failedAt.plusSeconds(15 * 60 - 1));
        box.reconcileDesiredUpdate();
        assertFalse(Files.exists(DESIRED));
        Instant due = failedAt.plusSeconds(15 * 60);
        at(box, due);
        box.reconcileDesiredUpdate();
        assertEquals(due, desired().requestedAt());
        assertEquals(due, desired().applyNotBefore());
        at(box, due.plusSeconds(60));
        box.reconcileDesiredUpdate();
        assertEquals(due, desired().requestedAt(), "the updater has not acted yet");

        box = UpdateTestSupport.box("int", TestSigningKeys.PUBLIC_SET_RESOURCE); // the app restarts meanwhile
        at(box, due.plusSeconds(120));
        box.onStart(null);
        assertEquals(due, desired().requestedAt());
        UpdateTestSupport.plantState("in-progress", "1.0.1", due, due.plusSeconds(130), null);
        box.reconcileDesiredUpdate();
        assertFalse(Files.exists(DESIRED));
    }

    @Test
    void aRolledBackVersionStaysOutAfterAManualAttemptThatOnlyFailedToDownload() throws IOException {
        available();
        at(T0);
        UpdateTestSupport.plantState("pull-failed", "1.0.1", T0.minusSeconds(60), T0.minusSeconds(30), "1.0.1");
        control.reconcileDesiredUpdate();
        assertFalse(Files.exists(DESIRED));

        store.recordManualRequest("1.0.1", T0);
        control.reconcileDesiredUpdate();
        assertEquals("manual", desired().requestedBy(), "by hand it still goes");

        UpdateTestSupport.plantState("pull-failed", "1.0.1", T0.minusSeconds(60), T0.minusSeconds(30), "1.0.0");
        store.clearManualRequest(T0);
        control.reconcileDesiredUpdate();
        assertEquals("auto", desired().requestedBy(), "the next version is not affected");
    }

    @Test
    void aHandledManualRequestDoesNotComeBackWithTheNextRequest() throws IOException {
        available();
        store.saveSettings(false, LocalTime.of(4, 0), T0);
        store.recordManualRequest("1.0.1", T0);
        at(T0);
        control.reconcileDesiredUpdate();
        UpdateTestSupport.plantState("pull-failed", "1.0.1", T0, T0.plusSeconds(30), null);
        control.reconcileDesiredUpdate();
        assertFalse(Files.exists(DESIRED), "automatic updates are off: no second attempt");
        assertNull(store.load().manualRequestedAt);
        UpdateTestSupport.plantState("pull-failed", "1.0.1", T0.plusSeconds(900), T0.plusSeconds(930), null);
        control.reconcileDesiredUpdate();
        assertFalse(Files.exists(DESIRED));
    }

    @Test
    void aManualRequestForAVersionNoLongerOnOfferIsDropped() throws IOException {
        available();
        at(T0);
        store.recordManualRequest("1.0.0-older", T0);
        control.reconcileDesiredUpdate();
        assertEquals("auto", desired().requestedBy());
        assertNull(store.load().manualRequestedVersion);
    }

    // ------------------------------------------------------------ a clock that jumps

    @Test
    void aManualRequestFromAFutureOrPastClockIsStillCarriedOutOnce() throws IOException {
        available();
        for (Instant wrong : List.of(Instant.parse("2031-01-01T00:00:00Z"), Instant.parse("2020-01-01T00:00:00Z"))) {
            Files.deleteIfExists(UpdateTestSupport.EXCHANGE.resolve("state.json"));
            store.recordManualRequest("1.0.1", wrong);
            at(wrong);
            control.reconcileDesiredUpdate();
            at(T0);
            control.reconcileDesiredUpdate();
            assertEquals("manual", desired().requestedBy());
            assertEquals(T0, desired().applyNotBefore(), "open now");
            assertEquals(wrong, desired().requestedAt(), "and still the same request");
            UpdateTestSupport.plantState("rolled-back", "1.0.1", wrong, T0, null);
            control.reconcileDesiredUpdate();
            assertFalse(Files.exists(DESIRED));
        }
    }

    @Test
    void aRequestHandledInTheFutureBlocksNoLaterOne() throws IOException {
        available();
        at(T0);
        Instant future = Instant.parse("2031-01-01T00:00:00Z");
        UpdateTestSupport.plantState("rolled-back", "1.0.1", future, future, null);
        store.recordManualRequest("1.0.1", T0);
        control.reconcileDesiredUpdate();
        assertEquals(T0, desired().requestedAt());

        UpdateControl box = availableOnInt();
        UpdateTestSupport.plantState("pull-failed", "1.0.1", future, future, null);
        store.clearManualRequest(T0);
        box.reconcileDesiredUpdate();
        assertEquals("auto", desired().requestedBy());
        assertEquals(T0, desired().applyNotBefore(), "a retry is not put off until 2031");
    }

    @Test
    void aNewRequestInTheSecondOfTheOneHandledLastIsToldApart() throws IOException {
        UpdateControl box = availableOnInt();
        UpdateTestSupport.plantState("pull-failed", "1.0.0", T0, T0, null);
        box.reconcileDesiredUpdate();
        assertEquals(T0.plusSeconds(1), desired().requestedAt());
    }

    @Test
    void aNightChosenByAFutureClockIsChosenAgain() throws IOException {
        available();
        at(Instant.parse("2031-01-01T00:00:00Z"));
        control.reconcileDesiredUpdate();
        at(T0);
        control.reconcileDesiredUpdate();
        assertEquals(Instant.parse("2026-09-02T02:00:00Z"), desired().applyNotBefore());
    }

    // ------------------------------------------------------------ what the stored manifest still counts for

    @Test
    void aStoredManifestTheBoxMayNotInstallIsNeitherOfferedNorRequested() throws Exception {
        at(T0);
        assertNotOffered(UpdateTestSupport.manifest("stable", "1.0.0-SNAPSHOT"), TestSigningKeys.privateKey(), "the running version");
        assertNotOffered(UpdateTestSupport.manifest("int", "1.0.1"), TestSigningKeys.privateKey(), "the other channel");
        assertNotOffered(UpdateTestSupport.manifest("stable", "1.0.1"),
                KeyPairGenerator.getInstance("Ed25519").generateKeyPair().getPrivate(), "a key not in the image");
    }

    private void assertNotOffered(byte[] manifest, PrivateKey key, String why) throws IOException {
        available();
        control.reconcileDesiredUpdate();
        assertTrue(Files.exists(DESIRED));
        store.recordCheck(UpdateCheckOutcome.UPDATE_AVAILABLE, new ManifestParser().parse(manifest), manifest,
                TestSigningKeys.sign(manifest, key), T0);
        store.recordManualRequest(store.load().availableVersion, T0);
        assertNull(control.status().getAvailable(), why);
        assertThrows(WebApplicationException.class, control::applyNow, why);
        control.reconcileDesiredUpdate();
        assertFalse(Files.exists(DESIRED), why);
    }

    @Test
    void withoutAnAddressNothingIsOfferedOrRequestedFromTheStartOn() throws IOException {
        available();
        at(T0);
        control.reconcileDesiredUpdate();
        store.recordManualRequest("1.0.1", T0);
        control.useBaseUrl(null, true);
        control.onStart(null);
        assertFalse(Files.exists(DESIRED), "the updater would not wait for the next check");
        assertNull(control.status().getAvailable());
        assertThrows(WebApplicationException.class, control::applyNow);

        control.useBaseUrl("http://127.0.0.1:1", false); // insecure-base-url
        control.reconcileDesiredUpdate();
        assertFalse(Files.exists(DESIRED));

        control.useBaseUrl(ManifestServer.url(), true);
        control.reconcileDesiredUpdate();
        assertEquals("auto", desired().requestedBy(), "back on, but not with the old request by hand");
    }

    @Test
    void nothingAvailableMeansNoFile() throws IOException {
        available();
        at(T0);
        control.reconcileDesiredUpdate();
        store.recordCheck(UpdateCheckOutcome.NO_UPDATE, null, null, null, T0);
        control.reconcileDesiredUpdate();
        assertFalse(Files.exists(DESIRED));
    }
}
