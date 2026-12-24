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
import java.util.stream.Stream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;

import com.sun.net.httpserver.HttpHandler;

import de.gxp.api.model.WeatherHourDto.ConditionEnum;

class ForecastLoaderTest {

    private static final Instant START = Instant.parse("2026-12-24T10:20:00Z");
    private static final byte[] RUN = new MosmixFixture(Instant.parse("2026-12-24T09:00:00Z"),
            Instant.parse("2026-12-24T10:00:00Z"), 24).kmz();
    /** The one that knows the day from midnight in Berlin on: colder and with snow. */
    private static final MosmixFixture EVENING = evening("2026-12-23T21:00:00Z", "10776");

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
        return loader(server.forecastUrl(), pause, packed);
    }

    private ForecastLoader loader(String url, Duration pause, int packed) {
        return new ForecastLoader(store, () -> ZoneId.of("Europe/Berlin"), url, "gxp-backend/9.9",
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

    @ParameterizedTest
    @ValueSource(booleans = { false, true })
    void aNewStationDoesNotWaitForAStalledDownloadOfTheOld(boolean earlierHours) throws Exception {
        loader.close();
        loader = new ForecastLoader(store, () -> ZoneId.of("Europe/Berlin"), server.runsUrl(), "test",
                new ForecastLoader.Limits(Duration.ofMinutes(60), Duration.ZERO, Duration.ofHours(1), 1 << 20,
                        1 << 20),
                time);
        time.now = Instant.parse("2026-12-24T14:20:00Z");
        CountDownLatch asked = new CountDownLatch(1);
        CountDownLatch never = new CountDownLatch(1);
        HttpHandler stalled = exchange -> {
            asked.countDown();
            try {
                never.await();
            } catch (InterruptedException e) {
                // the server closes after the test
                Thread.currentThread().interrupt();
            }
        };
        byte[] next = new MosmixFixture(Instant.parse("2026-12-24T09:00:00Z"),
                Instant.parse("2026-12-24T10:00:00Z"), 24).station("K2100").kmz();
        server.handleForecast(exchange -> {
            boolean old = exchange.getRequestURI().getPath().contains("10776");
            if (old && !earlierHours) {
                stalled.handle(exchange);
                return;
            }
            byte[] body = old ? RUN : next;
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.handleEarlier(exchange -> {
            if (exchange.getRequestURI().getPath().contains("10776")) {
                stalled.handle(exchange);
                return;
            }
            exchange.sendResponseHeaders(404, -1);
            exchange.close();
        });
        view();
        assertTrue(asked.await(30, TimeUnit.SECONDS));

        store("K2100");
        idle();

        assertEquals("K2100", store.row.station());
        assertFalse(store.row.hours().isEmpty());
        assertNull(store.row.error());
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

    private static MosmixFixture evening(String issuedAt, String station) {
        Instant issue = Instant.parse(issuedAt);
        return new MosmixFixture(issue, issue.plus(Duration.ofHours(1)), 48).station(station)
                .row("TTT", i -> "271.15").row("ww", i -> "71.00");
    }

    /** From a source that keeps its earlier runs, in the afternoon. */
    private void withEarlierRuns() {
        loader.close();
        loader = loader(server.runsUrl(), Duration.ZERO, 1 << 20);
        time.now = Instant.parse("2026-12-24T14:20:00Z");
    }

    private void assertCompleteSinceMidnight() {
        List<Hour> hours = store.row.hours();
        assertEquals(Instant.parse("2026-12-23T23:00:00Z"), hours.getFirst().time());
        assertEquals(35, hours.size());
        // the last hour is the one the run's last step only begins
        hours.forEach(hour -> assertEquals(hour.time().isBefore(Instant.parse("2026-12-24T10:00:00Z")) ? -2.0 : 5.0,
                hour.temperature(), hour.time().toString()));
        assertEquals(ConditionEnum.SNOW, hours.get(9).condition());
        assertEquals(ConditionEnum.RAIN, hours.get(10).condition(), "the newer run knows that much of 09:00 UTC");
    }

    @Test
    void theFirstLoadInTheAfternoonKnowsTheDaySinceMidnight() {
        withEarlierRuns();
        server.serveEarlier(EVENING.kmz());

        look();

        assertCompleteSinceMidnight();
        assertEquals("\"v1\"", store.row.etag());
        assertEquals(Instant.parse("2026-12-24T09:00:00Z"), store.row.issuedAt());
        assertEquals(time.now, store.row.checkedAt());
        assertNull(store.row.error());
        assertTrue(server.forecastRequests.getFirst().startsWith("/runs/10776/LATEST.kmz "));
        assertEquals(1, server.earlierRequests.size());
        assertTrue(server.earlierRequests.getFirst().startsWith("/runs/10776/2026122321.kmz "));
        assertFalse(server.earlierRequests.getFirst().contains("\"v1\""), "the ETag is another file's");

        // neither when there is nothing newer nor for the next run
        time.now = time.now.plus(Duration.ofHours(1));
        look();
        assertCompleteSinceMidnight();
        server.serveForecast(new MosmixFixture(Instant.parse("2026-12-24T15:00:00Z"),
                Instant.parse("2026-12-24T16:00:00Z"), 18).kmz(), "\"v2\"");
        time.now = time.now.plus(Duration.ofHours(1));
        look();
        assertCompleteSinceMidnight();
        assertEquals("\"v2\"", store.row.etag());
        assertEquals(1, server.earlierRequests.size());
    }

    @Test
    void aRunThatKnowsTheWholeDayNeedsNoOther() {
        withEarlierRuns();
        time.now = Instant.parse("2026-12-23T23:30:00Z");
        server.serveForecast(EVENING.kmz(), "\"v1\"");

        look();

        assertEquals(Instant.parse("2026-12-23T23:00:00Z"), store.row.hours().getFirst().time());
        assertEquals(0, server.earlierRequests.size());
    }

    @Test
    void nobodyWaitsForTheEarlierHours() throws Exception {
        withEarlierRuns();
        CountDownLatch asked = new CountDownLatch(1);
        CountDownLatch answer = new CountDownLatch(1);
        byte[] body = EVENING.kmz();
        server.handleEarlier(exchange -> {
            asked.countDown();
            await(answer);
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        view();
        assertTrue(asked.await(5, TimeUnit.SECONDS));

        List<Hour> hours = view().state().hours();
        assertEquals(5.0, hours.get(1).temperature());
        assertNull(store.row.error());

        answer.countDown();
        idle();
        assertCompleteSinceMidnight();
        assertEquals(1, server.forecastRequests.size());
        assertEquals(1, server.earlierRequests.size());
    }

    static Stream<byte[]> uselessFiles() {
        return Stream.of(null, // 404
                "<html>Wartungsarbeiten</html>".getBytes(),
                MosmixFixture.zip(EVENING.kml().replaceFirst("\\?>", "?><!DOCTYPE x [<!ENTITY e \"1\">]>")),
                evening("2026-12-23T21:00:00Z", "K2100").kmz(),
                evening("2026-12-23T15:00:00Z", "10776").kmz());
    }

    @ParameterizedTest
    @MethodSource("uselessFiles")
    void withoutAUsableEarlierRunTheForecastIsAsItIsAndTheFileNotAskedForAgain(byte[] file) {
        withEarlierRuns();
        if (file != null) {
            server.serveEarlier(file);
        }
        look();

        assertNull(store.row.error());
        assertEquals("\"v1\"", store.row.etag());
        assertEquals(Instant.parse("2026-12-24T09:00:00Z"), store.row.hours().getFirst().time());
        assertNull(store.row.hours().getFirst().temperature());

        time.now = time.now.plus(Duration.ofHours(1));
        look();
        assertEquals(2, server.forecastRequests.size());
        assertEquals(1, server.earlierRequests.size());
    }

    @Test
    void anEarlierRunThatFailedOnTheWayIsAskedForWithTheNextLoad() {
        withEarlierRuns();
        server.failEarlier(503);
        look();
        look();
        assertNull(store.row.error());
        assertEquals(1, server.earlierRequests.size());

        server.serveEarlier(EVENING.kmz());
        time.now = time.now.plus(Duration.ofHours(1));
        look();

        assertCompleteSinceMidnight();
        assertEquals(2, server.earlierRequests.size());
    }

    @Test
    void aStationChangedWhileTheEarlierHoursLoadGetsNoneOfThem() throws Exception {
        withEarlierRuns();
        CountDownLatch asked = new CountDownLatch(1);
        CountDownLatch answer = new CountDownLatch(1);
        byte[] body = EVENING.kmz();
        server.handleEarlier(exchange -> {
            asked.countDown();
            await(answer);
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        view();
        assertTrue(asked.await(5, TimeUnit.SECONDS));
        server.failForecast(503);

        store("K2100");
        answer.countDown();
        idle();

        assertEquals("K2100", store.row.station());
        assertTrue(store.row.hours().isEmpty(), "that would be the old station's forecast");
        assertEquals(1, server.earlierRequests.size());
    }
}
