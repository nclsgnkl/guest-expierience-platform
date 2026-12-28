package de.gxp.update.control;

import java.time.Clock;
import java.time.DateTimeException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.security.PublicKey;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;

import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;

import de.gxp.api.model.UpdateCheckOutcome;
import de.gxp.api.model.UpdateSettingsRequest;
import de.gxp.api.model.UpdateStatusDto;
import de.gxp.audit.control.AuditControl;
import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.property.control.PropertyControl;
import de.gxp.update.entity.UpdateChannel;
import de.gxp.update.entity.UpdateChannelMapper;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.runtime.ShutdownEvent;
import io.quarkus.runtime.StartupEvent;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;

/**
 * Control — the update channel's single public entry point: the check
 * ({@link #checkForUpdate}, {@link #checkEveryMinute}), the desired-file reconciliation ({@link #reconcileDesiredUpdate}) and the
 * four manager operations (audited). Orchestration only: the row lives behind
 * {@link UpdateStateStore} (short transactions of its own — HTTP and file
 * I/O never run inside one), the files behind {@link ExchangeFiles}.
 *
 * <p><b>Logging:</b> an outcome code and, for a transport
 * failure, an exception class name. Never a URL, never a body byte.
 */
@ApplicationScoped
public class UpdateControl {

    private static final Logger LOG = Logger.getLogger(UpdateControl.class);
    private static final Set<String> CHANNELS = Set.of("int", "stable");
    static final Duration APPLY_WINDOW = Duration.ofSeconds(ExchangeFiles.APPLY_WINDOW_SECONDS);
    /** The old version never stopped running, so trying again is harmless. */
    private static final Set<String> FAILED_BEFORE_SWAP = Set.of("pull-failed", "disk-full", "backup-failed", "interrupted");
    /** On int; stable waits for the next apply time. */
    static final Duration RETRY_AFTER = Duration.ofMinutes(15);

    private final UpdateStateStore store;
    private final ExchangeFiles files;
    private final ManifestClient client;
    private final ManifestVerifier verifier;
    private final SigningKeyLoader keys;
    private final ManifestParser parser = new ManifestParser();
    private final PropertyControl propertyControl;
    private final AuditControl auditControl;
    private final SemanticVersion running;
    private final String channel;
    private final long jitterSeconds;
    private final ReentrantLock checkLock = new ReentrantLock();
    private final CountDownLatch stopping = new CountDownLatch(1);

    /** Read per check; a package-private override exists for the test cases that need another value. */
    private volatile String baseUrl;
    private volatile boolean allowPlainHttp;
    private volatile Clock clock = Clock.systemUTC();

    UpdateControl(UpdateStateStore store, ExchangeFiles files, ManifestClient client, ManifestVerifier verifier,
            SigningKeyLoader keys, PropertyControl propertyControl, AuditControl auditControl,
            @ConfigProperty(name = "quarkus.application.version") String runningVersion,
            @ConfigProperty(name = "gxp.update.base-url") Optional<String> baseUrl,
            @ConfigProperty(name = "gxp.update.channel") String channel,
            @ConfigProperty(name = "gxp.update.check-jitter-seconds") long jitterSeconds,
            @ConfigProperty(name = "gxp.update.allow-plain-http") boolean allowPlainHttp) {
        this.store = store;
        this.files = files;
        this.client = client;
        this.verifier = verifier;
        this.keys = keys;
        this.propertyControl = propertyControl;
        this.auditControl = auditControl;
        try {
            this.running = SemanticVersion.parse(runningVersion);
        } catch (IllegalArgumentException e) {
            throw new IllegalStateException("quarkus.application.version is not MAJOR.MINOR.PATCH[-QUALIFIER]");
        }
        this.baseUrl = baseUrl.map(String::strip).filter(s -> !s.isEmpty()).orElse(null);
        this.channel = channel;
        this.jitterSeconds = jitterSeconds;
        this.allowPlainHttp = allowPlainHttp;
    }

    /**
     * An unknown channel refuses to boot rather than to 404 on every check. A request left from before the start
     * goes at once if it no longer holds, say because the address was removed: the updater does not wait.
     */
    void onStart(@Observes StartupEvent event) {
        if (!CHANNELS.contains(channel)) {
            throw new IllegalStateException("GXP_UPDATE_CHANNEL must be int or stable");
        }
        tryReconcile(); // updates never keep the box from starting
    }

    /** Quarkus sends this before it waits for the worker threads; a check still in its pause would outlast {@code docker stop}. */
    void onStop(@Observes ShutdownEvent event) {
        stopping.countDown();
    }

    // ------------------------------------------------------------ scheduler entry points

    /**
     * Hourly, for stable: pauses 0..jitter seconds (a fleet must not hit the server in one second), then checks.
     * No pause while updates are off, and no check once the app is stopping.
     */
    public void checkForUpdate() {
        if (installsAtOnce()) {
            return; // checkEveryMinute does it
        }
        long pause = whyOff() == null ? ThreadLocalRandom.current().nextLong(jitterSeconds + 1) : 0;
        try {
            if (stopping.await(pause, TimeUnit.SECONDS)) {
                return;
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return;
        }
        runCheck();
    }

    /** Every minute, for int only: a new version is to run within minutes. */
    public void checkEveryMinute() {
        if (installsAtOnce()) {
            runCheck();
        }
    }

    /**
     * Makes the desired file agree with the row, the settings, the updater's state and the clock: at start, every
     * 15 minutes, after every check and after every change by a manager. Never call it inside a transaction: it
     * reads what is committed, and it waits for another run that may need the row.
     *
     * <p>A request is known by its {@code requestedAt} alone, and only equality counts. The clock may jump either
     * way (a Raspberry Pi has none that survives a power cut), so "later than" says nothing about it.
     */
    public synchronized void reconcileDesiredUpdate() {
        UpdateChannel row = store.load();
        boolean offered = isOffered(row);
        Optional<ExchangeFiles.DesiredUpdate> existing = files.readDesired().filter(desired -> isFor(desired, row));
        Optional<ExchangeFiles.UpdaterState> state = files.readState();
        Instant handled = state.map(ExchangeFiles.UpdaterState::lastRequestedAt).orElse(null);
        Instant now = UpdateStateStore.seconds(clock.instant());

        if (row.manualRequestedAt != null) {
            if (offered && row.availableVersion.equals(row.manualRequestedVersion)
                    && !row.manualRequestedAt.equals(handled)) {
                boolean waiting = existing.isPresent()
                        && ExchangeFiles.REQUESTED_BY_MANUAL.equals(existing.get().requestedBy())
                        && existing.get().requestedAt().equals(row.manualRequestedAt)
                        && isOpen(existing.get(), now);
                if (!waiting) {
                    files.writeDesired(desired(row, row.manualRequestedAt, ExchangeFiles.REQUESTED_BY_MANUAL, now));
                }
                return;
            }
            // handled, or for a version no longer on offer; left there it would look new after the next request
            store.clearManualRequest(row.manualRequestedAt);
        }

        if (!offered || !row.autoUpdateEnabled || state.filter(s -> rulesOut(s, row.availableVersion)).isPresent()) {
            files.deleteDesired();
            return;
        }
        boolean failedBefore = state.filter(s -> row.availableVersion.equals(s.dto().getAttemptedVersion())).isPresent();
        Instant next = installsAtOnce() ? now : nextOccurrence(row, now);
        boolean waiting = existing.isPresent()
                && ExchangeFiles.REQUESTED_BY_AUTO.equals(existing.get().requestedBy())
                && !(failedBefore && existing.get().requestedAt().equals(handled))
                && (isOpen(existing.get(), now) || existing.get().applyNotBefore().equals(next));
        if (waiting) {
            return; // the updater has yet to act on it: requestedAt stays the same
        }
        if (failedBefore && installsAtOnce() && !retryIsDue(state.get(), now)) {
            files.deleteDesired();
            return;
        }
        files.writeDesired(desired(row, newRequestTime(now, handled), ExchangeFiles.REQUESTED_BY_AUTO, next));
    }

    /** For callers whose own work is done without it; the scheduler tries again within 15 minutes. */
    private void tryReconcile() {
        try {
            reconcileDesiredUpdate();
        } catch (RuntimeException e) {
            LOG.warnf("Update reconcile failed: %s", e.getClass().getName());
        }
    }

    /** One automatic attempt per version, unless it failed before the versions were swapped. */
    private static boolean rulesOut(ExchangeFiles.UpdaterState state, String version) {
        return version.equals(state.rolledBackVersion())
                || version.equals(state.dto().getAttemptedVersion()) && !FAILED_BEFORE_SWAP.contains(state.dto().getOutcome());
    }

    /** A failure later than now means the clock went back; then it is due as well. */
    private static boolean retryIsDue(ExchangeFiles.UpdaterState state, Instant now) {
        Instant failedAt = state.dto().getUpdatedAt().toInstant();
        return failedAt.isAfter(now) || !now.isBefore(failedAt.plus(RETRY_AFTER));
    }

    /** Whether the updater would act on it now. */
    private static boolean isOpen(ExchangeFiles.DesiredUpdate desired, Instant now) {
        return !desired.applyNotBefore().isAfter(now) && desired.applyNotBefore().plus(APPLY_WINDOW).isAfter(now);
    }

    private static boolean isFor(ExchangeFiles.DesiredUpdate desired, UpdateChannel row) {
        return Arrays.equals(desired.manifest(), row.availableManifest)
                && Arrays.equals(desired.signature(), row.availableSignature);
    }

    /** Now, but never the time of the request handled last: after the clock went back it would pass for that one. */
    private static Instant newRequestTime(Instant now, Instant handled) {
        return now.equals(handled) ? now.plusSeconds(1) : now;
    }

    private boolean installsAtOnce() {
        return "int".equals(channel);
    }

    /**
     * Whether the stored manifest may be offered and installed. Checked at every use, because the row outlives the
     * image: the version, the channel and the keys may have changed since it was stored.
     */
    private boolean isOffered(UpdateChannel row) {
        if (row.availableVersion == null || whyOff() != null
                || !verifier.verify(row.availableManifest, row.availableSignature, keys.keys())) {
            return false;
        }
        try {
            return parser.accept(parser.parse(row.availableManifest), channel, running) == null;
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    /** Why updates are off on this box, or {@code null}; then nothing is asked for, offered or installed. */
    private UpdateCheckOutcome whyOff() {
        String base = baseUrl;
        if (base == null) {
            return UpdateCheckOutcome.NOT_CONFIGURED;
        }
        if (keys.keys().isEmpty()) {
            return UpdateCheckOutcome.NO_TRUSTED_KEYS;
        }
        if (!base.startsWith("https://") && !allowPlainHttp || client.withholdsToken(manifestUrl(base))) {
            return UpdateCheckOutcome.INSECURE_BASE_URL;
        }
        return null;
    }

    private String manifestUrl(String base) {
        return (base.endsWith("/") ? base.substring(0, base.length() - 1) : base) + "/manifest/" + channel + ".json";
    }

    // ------------------------------------------------------------ the manager API

    /** The row, the configuration, the running version, the desired file's schedule and the updater's state — no raw bytes. */
    public UpdateStatusDto status() {
        UpdateChannel row = store.load();
        UpdateStatusDto status = UpdateChannelMapper.toStatus(row, isOffered(row))
                .currentVersion(running.toString())
                .channel(channel)
                .configured(baseUrl != null && !keys.keys().isEmpty())
                .timezone(propertyControl.get().getTimezone());
        files.readDesired().ifPresent(desired -> status.scheduledFor(desired.applyNotBefore().atOffset(ZoneOffset.UTC)));
        files.readState().ifPresent(state -> status.updater(state.dto()));
        return status;
    }

    /**
     * Audited one row per changed field; the desired file is reconciled at once. Fails if an older request stays
     * behind; the settings are saved all the same, and the scheduler corrects the file.
     */
    public UpdateStatusDto updateSettings(UpdateSettingsRequest request) {
        LocalTime applyAt;
        try {
            applyAt = LocalTime.parse(request.getApplyAt());
        } catch (DateTimeException e) {
            throw ApiErrors.badRequest("validation-failed", "applyAt must be HH:MM");
        }
        QuarkusTransaction.requiringNew().run(() -> {
            UpdateChannel row = store.loadToChange();
            UpdateSettingsRequest before = new UpdateSettingsRequest().autoUpdateEnabled(row.autoUpdateEnabled)
                    .applyAt(row.applyAt.toString());
            store.saveSettings(request.getAutoUpdateEnabled(), applyAt, clock.instant());
            auditControl.record(AuditControl.ACTION_UPDATE, AuditControl.ENTITY_UPDATE_SETTINGS, "1",
                    AuditControl.changedFields(before, request));
        });
        try {
            reconcileDesiredUpdate();
        } catch (RuntimeException e) {
            if (files.mayHoldDesired()) {
                throw e; // the updater could still install by the old request, so the manager must not read "off"
            }
            LOG.warnf("Update reconcile failed: %s", e.getClass().getName());
        }
        return status();
    }

    /** {@code 409 no-update-available} without an update on offer; otherwise a manual request with apply-not-before = now. */
    public UpdateStatusDto applyNow() {
        UpdateChannel row = store.load();
        if (!isOffered(row)) {
            throw ApiErrors.conflict("no-update-available", "No verified update is available to apply");
        }
        Instant handled = files.readState().map(ExchangeFiles.UpdaterState::lastRequestedAt).orElse(null);
        Instant requestedAt = newRequestTime(UpdateStateStore.seconds(clock.instant()), handled);
        QuarkusTransaction.requiringNew().run(() -> {
            store.recordManualRequest(row.availableVersion, requestedAt);
            auditControl.record(AuditControl.ACTION_UPDATE_APPLY, AuditControl.ENTITY_UPDATE, row.availableVersion, null);
        });
        reconcileDesiredUpdate(); // a failure reaches the manager: without the file the updater knows of no request
        return status();
    }

    /**
     * NOT transactional: the check talks HTTP for up to ~15 s; the audit
     * row opens its own transaction afterwards. The row is written even when
     * the check fails or a concurrent check held the lock and this call only returned its
     * outcome: what is audited is that the manager ASKED, and
     * the returned status carries the outcome of the check that ran.
     */
    public UpdateStatusDto checkNow() {
        try {
            runCheck();
        } finally {
            auditControl.record(AuditControl.ACTION_UPDATE_CHECK, AuditControl.ENTITY_UPDATE, null, null);
        }
        return status();
    }

    // ------------------------------------------------------------ the check

    /** Fetch, verify, parse, decide; returns the recorded outcome. Serialized by a lock — a concurrent call returns the current one. */
    UpdateCheckOutcome runCheck() {
        if (!checkLock.tryLock()) {
            return UpdateCheckOutcome.fromValue(store.load().lastCheckOutcome);
        }
        try {
            UpdateCheckOutcome outcome = fetchAndDecide();
            tryReconcile();
            return outcome;
        } finally {
            checkLock.unlock();
        }
    }

    private UpdateCheckOutcome fetchAndDecide() {
        UpdateCheckOutcome off = whyOff();
        if (off != null) {
            return record(off, null);
        }
        String url = manifestUrl(baseUrl);
        // ONE deadline for the whole check (at most 15 s): the .sig fetch gets what the manifest left
        long startedAt = System.nanoTime();
        ManifestClient.Fetched manifest = client.get(url, ManifestClient.TOTAL_DEADLINE);
        if (!manifest.ok()) {
            return record(failureOf(manifest), manifest.exceptionClassName());
        }
        Duration remaining = ManifestClient.TOTAL_DEADLINE.minus(Duration.ofNanos(System.nanoTime() - startedAt));
        ManifestClient.Fetched signatureText = client.get(url + ".sig", remaining);
        if (!signatureText.ok()) {
            return record(failureOf(signatureText), signatureText.exceptionClassName());
        }
        byte[] signature = decodeSignature(signatureText.body());
        if (!verifier.verify(manifest.body(), signature, keys.keys())) {
            return record(UpdateCheckOutcome.INVALID_SIGNATURE, null); // before any parse
        }
        Manifest parsed;
        try {
            parsed = parser.parse(manifest.body());
        } catch (IllegalArgumentException e) {
            return record(UpdateCheckOutcome.MALFORMED, null);
        }
        UpdateCheckOutcome rejected = parser.accept(parsed, channel, running);
        if (rejected != null) {
            return record(rejected, null);
        }
        store.recordCheck(UpdateCheckOutcome.UPDATE_AVAILABLE, parsed, manifest.body(), signature, clock.instant());
        return UpdateCheckOutcome.UPDATE_AVAILABLE;
    }

    /** Logs a failure once, not at every check: int checks every minute. */
    private UpdateCheckOutcome record(UpdateCheckOutcome outcome, String exceptionClassName) {
        String before = store.recordCheck(outcome, null, null, null, clock.instant());
        if (!outcome.toString().equals(before) && outcome != UpdateCheckOutcome.NO_UPDATE
                && outcome != UpdateCheckOutcome.NOT_CONFIGURED) {
            if (exceptionClassName == null) {
                LOG.warnf("Update check failed: %s", outcome.toString());
            } else {
                LOG.warnf("Update check failed: %s (%s)", outcome.toString(), exceptionClassName);
            }
        }
        return outcome;
    }

    private static UpdateCheckOutcome failureOf(ManifestClient.Fetched fetched) {
        return switch (fetched.kind()) {
            case HTTP_ERROR -> UpdateCheckOutcome.HTTP_ERROR;
            case TOKEN_REJECTED -> UpdateCheckOutcome.TOKEN_REJECTED;
            case TOKEN_WITHHELD -> UpdateCheckOutcome.INSECURE_BASE_URL;
            case TOO_LARGE -> UpdateCheckOutcome.TOO_LARGE;
            case UNREACHABLE -> UpdateCheckOutcome.UNREACHABLE;
        };
    }

    /** The .sig body is base64 of exactly 64 raw bytes; anything else is "not a signature". */
    private static byte[] decodeSignature(byte[] body) {
        try {
            String text = new String(body, java.nio.charset.StandardCharsets.US_ASCII).strip();
            if (!ExchangeFiles.BASE64.matcher(text).matches()) {
                return null;
            }
            byte[] raw = Base64.getDecoder().decode(text);
            return raw.length == ManifestVerifier.SIGNATURE_LENGTH ? raw : null;
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    // ------------------------------------------------------------ helpers

    private static ExchangeFiles.DesiredUpdate desired(UpdateChannel row, Instant requestedAt, String requestedBy,
            Instant applyNotBefore) {
        return new ExchangeFiles.DesiredUpdate(row.availableVersion, row.availableArtifactRef, row.availableSha256,
                requestedAt, requestedBy, applyNotBefore, row.availableManifest, row.availableSignature);
    }

    /** The next {@code applyAt} in the property's zone strictly after {@code now}. */
    private Instant nextOccurrence(UpdateChannel row, Instant now) {
        ZoneId zone = propertyZone();
        ZonedDateTime today = ZonedDateTime.ofInstant(now, zone);
        ZonedDateTime candidate = today.with(row.applyAt);
        if (!candidate.toInstant().isAfter(now)) {
            candidate = LocalDate.from(today).plusDays(1).atTime(row.applyAt).atZone(zone);
        }
        return candidate.toInstant();
    }

    /** Validated on write by PropertyControl; the UTC fallback is defensive only. */
    private ZoneId propertyZone() {
        try {
            return ZoneId.of(propertyControl.get().getTimezone());
        } catch (DateTimeException e) {
            LOG.warnf("Property timezone unusable, using UTC: %s", e.getClass().getName());
            return ZoneOffset.UTC;
        }
    }

    // ------------------------------------------------------------ test seams (package-private, %test only)

    void useClock(Clock clock) {
        this.clock = clock;
    }

    void useBaseUrl(String baseUrl, boolean allowPlainHttp) {
        this.baseUrl = baseUrl;
        this.allowPlainHttp = allowPlainHttp;
    }
}
