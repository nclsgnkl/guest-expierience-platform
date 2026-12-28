package de.gxp.update.control;

import java.io.Closeable;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermission;
import java.nio.file.attribute.PosixFilePermissions;
import java.time.Clock;
import java.time.Instant;
import java.util.Base64;
import java.util.Optional;
import java.util.Set;

import de.gxp.audit.control.AuditControl;
import de.gxp.property.control.PropertyControl;
import de.gxp.update.ManifestServer;
import de.gxp.update.TestSigningKeys;
import io.quarkus.arc.Arc;
import io.quarkus.narayana.jta.QuarkusTransaction;
import jakarta.persistence.EntityManager;

/** Shared arrangement for the update channel's {@code @QuarkusTest}s: seeded row, empty exchange dir, default seams. */
public final class UpdateTestSupport {

    static final Path EXCHANGE = Path.of("target/update-exchange");

    private UpdateTestSupport() {
    }

    /** Back to the V29 seed (tests share one database) and an empty exchange directory. */
    static void reset(EntityManager entityManager, UpdateControl control) throws IOException {
        QuarkusTransaction.requiringNew().run(() -> entityManager.createNativeQuery(
                "update update_channel set auto_update_enabled = true, apply_at = '04:00', last_check_at = null,"
                        + " last_check_outcome = 'never-checked', available_version = null, available_artifact_ref = null,"
                        + " available_sha256 = null, available_published_at = null, available_manifest = null,"
                        + " available_signature = null, manual_requested_version = null, manual_requested_at = null,"
                        + " updated_at = now()").executeUpdate());
        Files.createDirectories(EXCHANGE);
        Files.deleteIfExists(EXCHANGE.resolve(ExchangeFiles.DESIRED_FILE));
        Files.deleteIfExists(EXCHANGE.resolve(ExchangeFiles.STATE_FILE));
        control.useClock(Clock.systemUTC());
        control.useBaseUrl(ManifestServer.url(), true);
        useToken(null);
        ManifestServer.serveNothing();
    }

    /** The token the running application sends from now on; {@code null} for none. */
    public static void useToken(String token) {
        Arc.container().instance(ManifestClient.class).get().useToken(token);
    }

    /** The clock the running application goes by from now on. */
    public static void useClock(Clock clock) {
        Arc.container().instance(UpdateControl.class).get().useClock(clock);
    }

    /** Puts a file where the exchange directory belongs, so that nothing can be written there, until closed. */
    public static Closeable unwritableExchange() throws IOException {
        Path aside = EXCHANGE.resolveSibling("update-exchange-aside");
        Files.move(EXCHANGE, aside);
        Files.createFile(EXCHANGE);
        return () -> {
            Files.delete(EXCHANGE);
            Files.move(aside, EXCHANGE);
        };
    }

    /** Write-protects the exchange directory with everything in it, until closed. */
    public static Closeable readOnlyExchange() throws IOException {
        Set<PosixFilePermission> before = Files.getPosixFilePermissions(EXCHANGE);
        Files.setPosixFilePermissions(EXCHANGE, PosixFilePermissions.fromString("r-xr-xr-x"));
        return () -> Files.setPosixFilePermissions(EXCHANGE, before);
    }

    /** The control of a box on {@code channel}, running 1.0.0; row, files and server are the shared ones. */
    static UpdateControl box(String channel, String keyResource) {
        return box(channel, keyResource, 0);
    }

    static UpdateControl box(String channel, String keyResource, long jitterSeconds) {
        return box(channel, keyResource, jitterSeconds, "1.0.0");
    }

    static UpdateControl box(String channel, String keyResource, long jitterSeconds, String runningVersion) {
        return new UpdateControl(bean(UpdateStateStore.class), bean(ExchangeFiles.class), bean(ManifestClient.class),
                bean(ManifestVerifier.class), new SigningKeyLoader(keyResource), bean(PropertyControl.class),
                bean(AuditControl.class), runningVersion, Optional.of(ManifestServer.url()), channel, jitterSeconds, true);
    }

    private static <T> T bean(Class<T> type) {
        return Arc.container().instance(type).get();
    }

    /** The shared fixture's manifest with another channel and version. */
    static byte[] manifest(String channel, String version) throws IOException {
        return new String(ManifestServer.fixture("manifest.json"), StandardCharsets.UTF_8)
                .replace("\"stable\"", "\"" + channel + "\"").replace("1.0.1", version).getBytes(StandardCharsets.UTF_8);
    }

    static void serveSigned(byte[] manifest) {
        ManifestServer.serve(manifest, Base64.getEncoder().encode(TestSigningKeys.sign(manifest)));
    }

    /** What the updater reports after it handled the request made at {@code requestedAt}. */
    static void plantState(String outcome, String attemptedVersion, Instant requestedAt, Instant updatedAt,
            String rolledBackVersion) throws IOException {
        Files.writeString(EXCHANGE.resolve(ExchangeFiles.STATE_FILE), """
                {
                  "schemaVersion": 1,
                  "updatedAt": "%s",
                  "lastRequestedAt": "%s",
                  "attemptedVersion": "%s",
                  "outcome": "%s",
                  "rolledBack": false,
                  "currentImage": "gxp-backend:1.0.0",
                  "rolledBackVersion": %s
                }
                """.formatted(updatedAt, requestedAt, attemptedVersion, outcome,
                rolledBackVersion == null ? "null" : '"' + rolledBackVersion + '"'));
    }

    static void plantState(String fixtureName) throws IOException {
        Files.copy(ManifestServer.fixtures().resolve(fixtureName), EXCHANGE.resolve(ExchangeFiles.STATE_FILE),
                java.nio.file.StandardCopyOption.REPLACE_EXISTING);
    }
}
