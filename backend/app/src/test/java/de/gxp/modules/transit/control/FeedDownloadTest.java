package de.gxp.modules.transit.control;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class FeedDownloadTest {

    private static final FeedDownload.Limits LIMITS = new FeedDownload.Limits(100, 0, Duration.ofSeconds(2));
    private static final byte[] ARCHIVE = "a small archive".getBytes();

    @TempDir
    Path directory;

    private FakeFeedServer server;
    private ArchiveFile target;

    @BeforeEach
    void start() throws IOException {
        server = new FakeFeedServer(0);
        target = ArchiveFile.create(directory);
    }

    @AfterEach
    void stop() throws IOException {
        target.close();
        server.close();
    }

    private FeedDownload.Answer fetch(FeedDownload.Limits limits, String url, String etag, String lastModified)
            throws FeedException, InterruptedException {
        try (FeedDownload download = new FeedDownload("gxp-backend/9.9", limits)) {
            return download.fetch(url, target, etag, lastModified);
        }
    }

    private String code(FeedDownload.Limits limits, String url) {
        return assertThrows(FeedException.class, () -> fetch(limits, url, null, null)).code;
    }

    @Test
    void writesTheArchiveAndNamesItsValidators() throws Exception {
        server.serve(ARCHIVE, "\"v1\"");

        FeedDownload.Answer answer = fetch(LIMITS, server.url(), null, null);

        assertFalse(answer.unchanged());
        assertEquals("\"v1\"", answer.etag());
        assertEquals(FakeFeedServer.LAST_MODIFIED, answer.lastModified());
        assertArrayEquals(ARCHIVE, Files.readAllBytes(target.path()));
        assertEquals(new FakeFeedServer.Request("/latest.zip", null, null, "gxp-backend/9.9"),
                server.requests.get(0));
        // until it is opened, an instance that starts must not take it for left behind
        ArchiveFile.removeLeftBehind(directory);
        assertTrue(Files.exists(target.path()));
    }

    @Test
    void asksOnlyForSomethingNewer() throws Exception {
        server.serve(ARCHIVE, "\"v1\"");

        assertTrue(fetch(LIMITS, server.url(), "\"v1\"", "yesterday").unchanged());

        assertEquals("yesterday", server.requests.get(0).ifModifiedSince());
        assertEquals(0, Files.size(target.path()));
    }

    @Test
    void takesNoArchiveOverTheLimit() {
        server.serve(new byte[101], "\"v1\"");

        assertEquals("feed-too-large", code(LIMITS, server.url()));
    }

    @Test
    void doesNotAskWithoutFreeSpace() {
        assertEquals("insufficient-space",
                code(new FeedDownload.Limits(100, Long.MAX_VALUE, Duration.ofSeconds(2)), server.url()));
        assertTrue(server.requests.isEmpty());
    }

    @Test
    void anErrorAStrayNotModifiedOrABadAddressIsAFailedDownload() {
        server.fail(503);
        assertEquals("download-failed", code(LIMITS, server.url()));
        server.fail(304);
        assertEquals("download-failed", code(LIMITS, server.url()));
        FeedException bad = assertThrows(FeedException.class,
                () -> fetch(LIMITS, "no address?token=secret", null, null));
        assertEquals("download-failed", bad.code);
        assertFalse(bad.getMessage().contains("secret"));
    }

    @Test
    void givesUpOnABodyThatStalls() {
        server.handle(exchange -> {
            exchange.sendResponseHeaders(200, 50);
            exchange.getResponseBody().write('x');
            exchange.getResponseBody().flush();
        });
        Instant start = Instant.now();

        assertEquals("download-failed", code(LIMITS, server.url()));
        assertTrue(Duration.between(start, Instant.now()).toSeconds() < 10);
    }

    @Test
    void followsARedirect() throws Exception {
        try (FakeFeedServer other = new FakeFeedServer(0)) {
            other.serve(ARCHIVE, "\"v1\"");
            server.handle(exchange -> {
                exchange.getResponseHeaders().add("Location", other.url());
                exchange.sendResponseHeaders(302, -1);
                exchange.close();
            });

            fetch(LIMITS, server.url(), null, null);

            assertArrayEquals(ARCHIVE, Files.readAllBytes(target.path()));
        }
    }

    @Test
    void theBuildIsAsOldAsTheSourceSaysButNeverFromTheFuture() {
        assertEquals(Instant.parse("2026-12-01T03:00:00Z"),
                TimetableLoader.builtAt("Tue, 01 Dec 2026 03:00:00 GMT"));
        Instant before = Instant.now();
        for (String unusable : new String[] { null, "gestern", "Fri, 01 Jan 2100 00:00:00 GMT" }) {
            Instant built = TimetableLoader.builtAt(unusable);
            assertFalse(built.isBefore(before), unusable);
            assertFalse(built.isAfter(Instant.now()), unusable);
        }
    }
}
