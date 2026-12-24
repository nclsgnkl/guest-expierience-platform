package de.gxp.modules.weather.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.stream.IntStream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class ForecastLoaderTest {

    private static final Instant START = Instant.parse("2026-12-24T10:20:00Z");
    private static final byte[] RUN = new MosmixFixture(Instant.parse("2026-12-24T09:00:00Z"),
            Instant.parse("2026-12-24T10:00:00Z"), 24).kmz();

    /** The table, without a database. */
    private static final class Memory extends ForecastStore {

        private volatile State row = State.NONE;
        private volatile boolean full;

        Memory() {
            super(null, null);
        }

        @Override
        State state() {
            return row;
        }

        @Override
        void save(State state) {
            if (full) {
                throw new IllegalStateException("disk full");
            }
            row = state;
        }

        @Override
        void clear() {
            row = State.NONE;
        }
    }

    private static final class Time extends Clock {

        private volatile Instant now = START;

        @Override
        public Instant instant() {
            return now;
        }

        @Override
        public ZoneId getZone() {
            throw new UnsupportedOperationException();
        }

        @Override
        public Clock withZone(ZoneId zone) {
            throw new UnsupportedOperationException();
        }
    }

    private final Memory store = new Memory();
    private final Time time = new Time();
    private volatile String station = "10776";
    private FakeWeatherServer server;
    private ForecastLoader loader;

    @BeforeEach
    void start() throws IOException {
        server = new FakeWeatherServer(0);
        server.serveForecast(RUN, "\"v1\"");
        loader = loader(Duration.ZERO, 1 << 20);
    }

    @AfterEach
    void stop() {
        loader.close();
        server.close();
    }

    /** @param pause how long after a start, by the real clock, none follows for the same station */
    private ForecastLoader loader(Duration pause, int packed) {
        return new ForecastLoader(store, () -> ZoneId.of("Europe/Berlin"), server.forecastUrl(), "gxp-backend/9.9",
                new ForecastLoader.Limits(Duration.ofMinutes(60), pause, Duration.ofSeconds(5), packed, 1 << 20),
                time);
    }

    private ForecastLoader.View view() {
        return loader.view(station, () -> station);
    }

    private void idle() {
        WeatherTables.awaitIdle(loader);
    }

    /** Someone looks at the weather and the load this may start ends. */
    private void look() {
        view();
        idle();
    }

    private void store(String next) {
        station = next;
        loader.stationStored(() -> station);
    }

    @Test
    void loadsWhenSomeoneLooksAndThenAtMostOnceAnHour() {
        look();
        assertEquals("10776", store.row.station());
        assertEquals(Instant.parse("2026-12-24T09:00:00Z"), store.row.issuedAt());
        assertEquals(START, store.row.checkedAt());
        assertNull(store.row.error());
        assertTrue(server.forecastRequests.getFirst().startsWith("/forecast/10776.kmz "));
        assertTrue(server.forecastRequests.getFirst().contains("gxp-backend/9.9"));

        time.now = START.plus(Duration.ofMinutes(59));
        look();
        assertEquals(1, server.forecastRequests.size());

        // nothing newer: only the time of the check changes
        time.now = START.plus(Duration.ofMinutes(60));
        List<Hour> hours = store.row.hours();
        look();
        assertEquals(2, server.forecastRequests.size());
        assertTrue(server.forecastRequests.getLast().contains("\"v1\""));
        assertEquals(time.now, store.row.checkedAt());
        assertEquals(hours, store.row.hours());
        assertNull(store.row.error());
    }

    @Test
    void aRestartNeitherAsksAgainNorForgets() {
        look();
        loader.close();
        loader = loader(Duration.ZERO, 1 << 20);
        time.now = START.plus(Duration.ofMinutes(30));

        ForecastLoader.View view = view();

        assertFalse(view.loading());
        assertFalse(view.state().hours().isEmpty());
        assertEquals(1, server.forecastRequests.size());
    }

    @Test
    void afterAnErrorTheOldForecastStaysAndTheSourceRestsForTenMinutes() {
        loader.close();
        loader = new ForecastLoader(store, () -> ZoneId.of("Europe/Berlin"), server.forecastUrl(), "test",
                ForecastLoader.Limits.DEFAULT, time);
        look();
        List<Hour> hours = store.row.hours();
        server.failForecast(500);
        time.now = START.plus(Duration.ofHours(1));
        loader.forget();
        look();
        assertEquals("download-failed", store.row.error());
        assertEquals(hours, store.row.hours());
        assertEquals("\"v1\"", store.row.etag());

        loader.forget();
        time.now = START.plus(Duration.ofMinutes(69));
        look();
        assertEquals(2, server.forecastRequests.size());

        server.serveForecast(RUN, "\"v2\"");
        time.now = START.plus(Duration.ofMinutes(70));
        look();
        assertEquals(3, server.forecastRequests.size());
        assertNull(store.row.error());
        assertEquals("\"v2\"", store.row.etag());
    }

    @Test
    void everyFailureHasItsCodeAndNoneReplacesTheForecast() {
        look();
        List<Hour> hours = store.row.hours();

        server.failForecast(404);
        assertFails("station-unknown");
        // only an answer to a question with an ETag
        server.failForecast(304);
        store.row = new ForecastStore.State("10776", null, store.row.issuedAt(), START, null, hours);
        assertFails("download-failed");
        server.serveForecast("<html>Wartungsarbeiten</html>".getBytes(), "\"v2\"");
        assertFails("forecast-invalid");
        server.serveForecast(new byte[(1 << 20) + 1], "\"v3\"");
        assertFails("download-failed");
        server.close();
        assertFails("download-failed");

        assertEquals(hours, store.row.hours());
    }

    private void assertFails(String code) {
        time.now = time.now.plus(Duration.ofHours(1));
        look();
        assertEquals(code, store.row.error());
        assertEquals(time.now, store.row.checkedAt());
    }

    @Test
    void aStoredIdThatCouldBendTheAddressIsNeverSent() {
        station = "../10776";
        look();

        assertEquals("station-unknown", store.row.error());
        assertEquals(0, server.forecastRequests.size());
    }

    @Test
    void manyWhoLookShareOneLoadAndNobodyWaits() throws Exception {
        CountDownLatch asked = new CountDownLatch(1);
        CountDownLatch answer = new CountDownLatch(1);
        server.handleForecast(exchange -> {
            asked.countDown();
            await(answer);
            exchange.sendResponseHeaders(200, RUN.length);
            exchange.getResponseBody().write(RUN);
            exchange.close();
        });

        List<ForecastLoader.View> views = IntStream.range(0, 20).parallel().mapToObj(i -> view()).toList();
        assertTrue(asked.await(5, TimeUnit.SECONDS));
        assertTrue(view().loading());
        views.forEach(view -> {
            assertTrue(view.loading());
            assertTrue(view.state().hours().isEmpty());
        });
        answer.countDown();
        idle();

        assertFalse(view().state().hours().isEmpty());
        assertEquals(1, server.forecastRequests.size());
    }

    private static void await(CountDownLatch latch) {
        try {
            latch.await(5, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    @Test
    void anotherStationDropsTheForecastAndLoadsAtOnce() {
        store("10776");
        idle();
        assertEquals(1, server.forecastRequests.size());

        // the same one again, with another place
        store("10776");
        idle();
        assertEquals(1, server.forecastRequests.size());

        server.failForecast(500);
        store("K2100");
        idle();
        assertEquals("K2100", store.row.station());
        assertTrue(store.row.hours().isEmpty());
        assertTrue(server.forecastRequests.getLast().startsWith("/forecast/K2100.kmz "));
        assertFalse(server.forecastRequests.getLast().contains("\"v1\""), "the ETag was another station's");

        store(null);
        idle();
        assertEquals(ForecastStore.State.NONE, store.row);
        assertEquals(2, server.forecastRequests.size());
    }

    @Test
    void aStationChangedDuringALoadGetsItsOwnForecastOnly() throws Exception {
        CountDownLatch asked = new CountDownLatch(1);
        CountDownLatch answer = new CountDownLatch(1);
        server.handleForecast(exchange -> {
            if (exchange.getRequestURI().getPath().contains("10776")) {
                asked.countDown();
                await(answer);
                exchange.sendResponseHeaders(200, RUN.length);
                exchange.getResponseBody().write(RUN);
            } else {
                exchange.sendResponseHeaders(503, -1);
            }
            exchange.close();
        });
        view();
        assertTrue(asked.await(5, TimeUnit.SECONDS));

        store("K2100");
        assertTrue(view().loading());
        answer.countDown();
        idle();

        assertEquals("K2100", store.row.station());
        assertTrue(store.row.hours().isEmpty(), "that would be the old station's forecast");
        assertEquals(2, server.forecastRequests.size());
    }

    @Test
    void aStationRemovedDuringALoadLeavesNothing() throws Exception {
        CountDownLatch asked = new CountDownLatch(1);
        CountDownLatch answer = new CountDownLatch(1);
        server.handleForecast(exchange -> {
            asked.countDown();
            await(answer);
            exchange.sendResponseHeaders(200, RUN.length);
            exchange.getResponseBody().write(RUN);
            exchange.close();
        });
        view();
        assertTrue(asked.await(5, TimeUnit.SECONDS));

        store(null);
        answer.countDown();
        idle();

        assertEquals(ForecastStore.State.NONE, store.row);
        assertEquals(1, server.forecastRequests.size());
    }

    @Test
    void aResultThatCannotBeStoredDoesNotMakeEveryoneLoadAgain() {
        loader.close();
        loader = loader(Duration.ofMinutes(10), 1 << 20);
        store.full = true;

        look();
        look();

        assertEquals(1, server.forecastRequests.size());
    }

    @Test
    void aClockSetBackDoesNotStopTheLoading() {
        look();
        time.now = START.minus(Duration.ofDays(400));

        look();

        assertEquals(2, server.forecastRequests.size());
        assertEquals(time.now, store.row.checkedAt());
    }
}
