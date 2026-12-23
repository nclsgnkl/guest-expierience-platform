package de.gxp.modules.transit.control;

import static de.gxp.modules.transit.control.GtfsFixture.LAT;
import static de.gxp.modules.transit.control.GtfsFixture.LON;
import static de.gxp.modules.transit.control.GtfsFixture.STOP;
import static de.gxp.modules.transit.control.RealtimeFixture.feed;
import static de.gxp.modules.transit.control.RealtimeFixture.gzipped;
import static de.gxp.modules.transit.control.RealtimeFixture.late;
import static de.gxp.modules.transit.control.RealtimeFixture.trip;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.io.OutputStream;
import java.net.URI;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.logging.LogRecord;
import java.util.stream.Stream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import de.gxp.infrastructure.testsupport.LogSweep;

/** Against a fake source. Line 1 leaves at 08:00 daily; see {@link GtfsFixture}. */
class RealtimeLoaderTest {

    /** Wednesday, 07:00 in Berlin. */
    private static final Instant NOW = Instant.parse("2026-12-23T06:00:00Z");
    private static final Departures.RunId TODAY = new Departures.RunId("t1", LocalDate.of(2026, 12, 23));
    private static final RealtimeLoader.Limits LIMITS = new RealtimeLoader.Limits(Duration.ofSeconds(120),
            Duration.ofSeconds(10), Duration.ofSeconds(10), 1 << 20);

    @TempDir
    Path directory;

    private FakeFeedServer server;
    private StopTimetable timetable;
    private RealtimeLoader loader;

    @BeforeEach
    void start() throws IOException {
        server = new FakeFeedServer(0);
        timetable = TimetableImport.read(GtfsFixture.feed().zip(directory), STOP, LAT, LON, NOW,
                GtfsZip.Limits.DEFAULT).orElseThrow();
        loader = loader(LIMITS);
    }

    @AfterEach
    void stop() {
        server.close();
        loader.close();
    }

    private RealtimeLoader loader(RealtimeLoader.Limits limits) {
        return new RealtimeLoader(server.url(), "gxp-backend/test", limits);
    }

    private void serve(byte[] body, boolean gzip) {
        server.handle(exchange -> {
            if (gzip) {
                exchange.getResponseHeaders().add("Content-Encoding", "gzip");
            }
            exchange.sendResponseHeaders(200, body.length);
            try (OutputStream out = exchange.getResponseBody()) {
                out.write(body);
            }
        });
    }

    private static byte[] delayed(Instant builtAt, int seconds) {
        return feed(builtAt, trip("t1", "20261223", late(1, "p1", seconds)));
    }

    private Map<Integer, Integer> delays(Instant now) {
        Departures.Run run = loader.runs(timetable, now).get(TODAY);
        return run == null ? null : run.delays();
    }

    @Test
    void keepsTheUpdatesOfTheStopsTripsFromACompressedFeed() {
        serve(gzipped(feed(NOW,
                trip("t1", "20261223", late(1, "p1", 120)),
                trip("elsewhere", "20261223", late(1, "other", 60)),
                trip("t1", "never", late(1, "p1", 60)))), true);

        Map<Departures.RunId, Departures.Run> runs = loader.runs(timetable, NOW);

        assertEquals(Set.of(TODAY), runs.keySet());
        assertEquals(Map.of(1, 120, 2, 120, 3, 120), runs.get(TODAY).delays());
        assertEquals("gxp-backend/test", server.requests.get(0).userAgent());
    }

    @Test
    void asksAtMostOncePerIntervalForAllViewers() {
        serve(delayed(NOW, 120), false);
        server.hold();
        List<CompletableFuture<Map<Integer, Integer>>> viewers = Stream.of(1, 2, 3)
                .map(viewer -> CompletableFuture.supplyAsync(() -> delays(NOW)))
                .toList();
        server.release();

        viewers.forEach(viewer -> assertEquals(120, viewer.join().get(1)));
        delays(NOW.plusSeconds(119));
        assertEquals(1, server.requests.size());

        serve(delayed(NOW.plusSeconds(120), 180), false);
        assertEquals(180, delays(NOW.plusSeconds(120)).get(1));
        assertEquals(2, server.requests.size());
    }

    @Test
    void asksNobodyWhenNoTripIsDue() {
        // 04:00 in Berlin, four hours before the only departure
        assertTrue(loader.runs(timetable, NOW.minus(Duration.ofHours(3))).isEmpty());
        assertTrue(loader.runs(null, NOW).isEmpty());

        assertTrue(server.requests.isEmpty());
    }

    @Test
    void stillAsksAboutATripThatIsOverdue() {
        Instant late = Instant.parse("2026-12-23T07:30:00Z");
        serve(delayed(late, 2400), false);

        assertEquals(2400, delays(late).get(1));
    }

    @Test
    void anOldOrFutureFeedSaysNothing() {
        serve(delayed(NOW.minusSeconds(301), 120), false);
        assertTrue(loader.runs(timetable, NOW).isEmpty());

        serve(delayed(NOW.plus(Duration.ofHours(2)), 120), false);
        assertTrue(loader.runs(timetable, NOW.plusSeconds(120)).isEmpty());
    }

    @Test
    void whatWasFetchedAgesOutWhenTheSourceFails() {
        serve(delayed(NOW, 120), false);
        delays(NOW);
        server.fail(500);

        assertEquals(120, delays(NOW.plusSeconds(300)).get(1));
        assertTrue(loader.runs(timetable, NOW.plusSeconds(301)).isEmpty());
    }

    static Stream<Arguments> unusable() {
        byte[] padded = Arrays.copyOf(delayed(NOW, 120), 2 << 20);
        return Stream.of(
                Arguments.of("not protobuf", "<html>nope</html>".getBytes(), false),
                Arguments.of("truncated", Arrays.copyOf(delayed(NOW, 120), 30), false),
                Arguments.of("too large", padded, false),
                Arguments.of("too large unpacked", gzipped(padded), true),
                Arguments.of("not gzip", delayed(NOW, 120), true));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("unusable")
    void anUnusableAnswerIsNoRealtime(String name, byte[] body, boolean gzip) {
        serve(body, gzip);
        LogSweep logs = new LogSweep();
        logs.start();
        try {
            assertTrue(loader.runs(timetable, NOW).isEmpty());
        } finally {
            logs.stop();
        }

        assertFalse(logs.records().isEmpty(), "the failure is logged");
        for (LogRecord record : logs.records()) {
            String text = record.getMessage() + Arrays.toString(record.getParameters()) + record.getThrown();
            assertFalse(text.contains(URI.create(server.url()).getAuthority()), "no log names the source");
        }
    }

    @Test
    void aViewerDoesNotWaitForASlowSource() {
        loader.close();
        loader = loader(new RealtimeLoader.Limits(LIMITS.interval(), Duration.ofMillis(200), LIMITS.timeout(),
                LIMITS.bytes()));
        serve(delayed(NOW, 120), false);
        server.hold();

        Instant asked = Instant.now();
        assertTrue(loader.runs(timetable, NOW).isEmpty());
        assertTrue(Duration.between(asked, Instant.now()).compareTo(Duration.ofSeconds(5)) < 0);

        server.release();
        // the same fetch, still running or done: no second one
        Instant giveUp = Instant.now().plusSeconds(10);
        while (loader.runs(timetable, NOW).isEmpty() && Instant.now().isBefore(giveUp)) {
            Thread.onSpinWait();
        }
        assertEquals(120, delays(NOW).get(1));
        assertEquals(1, server.requests.size());
    }
}
