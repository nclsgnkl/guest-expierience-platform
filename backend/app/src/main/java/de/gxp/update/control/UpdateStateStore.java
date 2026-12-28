package de.gxp.update.control;

import java.time.Instant;
import java.time.LocalTime;
import java.time.temporal.ChronoUnit;

import de.gxp.api.model.UpdateCheckOutcome;
import de.gxp.update.entity.UpdateChannel;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;

/**
 * The feature's TRANSACTIONAL collaborator: every
 * database touch of the single {@code update_channel} row happens here, in
 * a short transaction of its own, so {@code UpdateControl} never holds a
 * transaction while it talks HTTP or writes a file. Package-private;
 * {@code AuditCoverageTest} scans {@code *Control.java} only, and this class
 * audits nothing — the Control does, on the request path.
 *
 * <p>Every instant is stored at SECOND precision:
 * the desired file renders {@code requestedAt} without a fraction, the
 * updater copies that into {@code state.lastRequestedAt}, and the reconcile
 * rule compares the two — a sub-second {@code manualRequestedAt} would never
 * equal its own handled copy.
 */
@ApplicationScoped
class UpdateStateStore {

    private final UpdateChannelRepository repository;

    UpdateStateStore(UpdateChannelRepository repository) {
        this.repository = repository;
    }

    /** A detached copy of the row — read outside the transaction as plain data. */
    @Transactional
    UpdateChannel load() {
        return repository.theRow();
    }

    /** The row for a caller that changes it in the same transaction. */
    @Transactional(Transactional.TxType.MANDATORY)
    UpdateChannel loadToChange() {
        return repository.theRowToChange();
    }

    /**
     * Records a check outcome at {@code at} and returns the one before.
     * {@code UPDATE_AVAILABLE} stores the parsed fields AND the verified raw
     * bytes (written together — the table's CHECK ties them), {@code NO_UPDATE}
     * clears them: the publisher took the update back. Every other outcome means
     * there was no manifest to go by, so what was found before stays.
     */
    @Transactional
    String recordCheck(UpdateCheckOutcome outcome, Manifest manifest, byte[] manifestBytes, byte[] signature, Instant at) {
        Instant now = seconds(at);
        UpdateChannel row = repository.theRowToChange();
        String before = row.lastCheckOutcome;
        row.lastCheckAt = now;
        row.lastCheckOutcome = outcome.toString();
        if (outcome == UpdateCheckOutcome.UPDATE_AVAILABLE) {
            row.availableVersion = manifest.version();
            row.availableArtifactRef = manifest.artifactRef();
            row.availableSha256 = manifest.sha256();
            row.availablePublishedAt = manifest.publishedAt();
            row.availableManifest = manifestBytes;
            row.availableSignature = signature;
        } else if (outcome == UpdateCheckOutcome.NO_UPDATE) {
            row.availableVersion = null;
            row.availableArtifactRef = null;
            row.availableSha256 = null;
            row.availablePublishedAt = null;
            row.availableManifest = null;
            row.availableSignature = null;
        }
        row.updatedAt = now;
        return before;
    }

    @Transactional
    void saveSettings(boolean autoUpdateEnabled, LocalTime applyAt, Instant at) {
        Instant now = seconds(at);
        UpdateChannel row = repository.theRowToChange();
        row.autoUpdateEnabled = autoUpdateEnabled;
        row.applyAt = applyAt;
        row.updatedAt = now;
    }

    @Transactional
    void recordManualRequest(String version, Instant at) {
        Instant now = seconds(at);
        UpdateChannel row = repository.theRowToChange();
        row.manualRequestedVersion = version;
        row.manualRequestedAt = now;
        row.updatedAt = now;
    }

    /** Forgets the manual request made at {@code requestedAt}, not one made since. */
    @Transactional
    void clearManualRequest(Instant requestedAt) {
        repository.clearManualRequest(requestedAt);
    }

    /** The exchange-file precision ({@code ss'Z'}, no fraction). */
    static Instant seconds(Instant instant) {
        return instant.truncatedTo(ChronoUnit.SECONDS);
    }
}
