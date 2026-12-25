package de.gxp.modules.transit.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CopyOnWriteArrayList;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import de.gxp.api.model.TransitStopDto;

class TimetableLoaderTest {

    private static final List<TransitStopDto> STOPS = List.of(GtfsFixture.stop("Markt", 49, 12));

    private final List<String> stored = new CopyOnWriteArrayList<>();
    @TempDir
    Path directory;

    private FakeFeedServer server;
    private TimetableLoader loader;

    @BeforeEach
    void start() throws IOException {
        server = new FakeFeedServer(0);
        TimetableStore store = new TimetableStore(null, null) {
            @Override
            State state() {
                return new State(Instant.now(), "\"v1\"", null, null, null, key(STOPS.getFirst()), null, null, null);
            }

            @Override
            void switchOver(GtfsZip zip, Instant builtAt, String etag, String lastModified,
                    List<TransitStopDto> stops, Optional<StopTimetable> timetable) {
                stored.add("nameless: " + files().isEmpty());
            }

            @Override
            void checked() {
                stored.add("checked");
            }

            @Override
            void failed(String code) {
                stored.add(code);
            }
        };
        loader = new TimetableLoader(store, Optional.of(server.url()), "test", directory);
    }

    @AfterEach
    void stop() {
        loader.close();
        server.close();
    }

    private void run() {
        loader.request(() -> STOPS, false);
        TransitTables.awaitIdle(loader);
    }

    /** Until when a run nobody asked for is held back. */
    private void waits(Duration expected) {
        Instant now = Instant.now();
        assertTrue(loader.recentlyFailed(now.plus(expected).minusSeconds(60)), "sooner than " + expected);
        assertFalse(loader.recentlyFailed(now.plus(expected).plusSeconds(1)), "later than " + expected);
    }

    private List<Path> files() {
        try (var files = Files.list(directory)) {
            return files.toList();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /** So a killed process leaves nothing either. */
    @Test
    void theDownloadHasNoNameWhileItIsReadAndIsGoneAfterwards(@TempDir Path source) throws IOException {
        server.serve(GtfsFixture.feed(), source, "\"v2\"");
        run();
        server.serve(new byte[] { 1 }, "\"v3\"");
        run();
        server.fail(503);
        run();

        assertEquals(List.of("nameless: true", "feed-invalid", "download-failed"), stored);
        assertEquals(List.of(), files());
    }

    @Test
    void runningOutOfMemoryIsAFailureLikeAnyOther() {
        loader.request(() -> {
            throw new OutOfMemoryError("test");
        }, false);
        TransitTables.awaitIdle(loader);

        assertEquals(List.of("import-failed"), stored);
        assertTrue(loader.recentlyFailed(Instant.now()));
    }

    @Test
    void aFeedDownloadedInVainIsLoadedAgainEverMoreRarely() {
        server.serve(new byte[] { 1 }, "\"v2\"");

        for (int hours : List.of(1, 2, 4, 8, 16, 24, 24)) {
            run();
            waits(Duration.ofHours(hours));
        }
        assertEquals(List.of("feed-invalid"), stored.stream().distinct().toList());

        // the source is back at the build that is loaded
        server.serve(new byte[] { 1 }, "\"v1\"");
        run();
        assertEquals("checked", stored.getLast());
        assertFalse(loader.recentlyFailed(Instant.now()));

        server.serve(new byte[] { 1 }, "\"v2\"");
        run();
        waits(Duration.ofHours(1));
    }

    @Test
    void otherStopsStartTheWaitAfresh() {
        server.serve(new byte[] { 1 }, "\"v2\"");
        run();
        run();
        waits(Duration.ofHours(2));

        loader.stopsChanged(() -> STOPS, () -> true);
        TransitTables.awaitIdle(loader);

        waits(Duration.ofHours(1));
    }

    @Test
    void withoutInternetItStaysAtAnHour() {
        server.fail(503);
        run();
        run();
        run();

        assertEquals("download-failed", stored.getLast());
        waits(Duration.ofHours(1));
    }
}
