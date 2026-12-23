package de.gxp.modules.transit.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.io.OutputStream;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;

import de.gxp.api.model.TransitDepartureDto;
import de.gxp.api.model.TransitLiveDto;
import de.gxp.api.model.TransitStopDto;
import de.gxp.modules.transit.FakeTimetableService;

/** The timetable client and the shared cache against a fake service and a clock the test moves. */
class TransitDataTest {

    private static final Instant NOW = Instant.parse("2026-12-23T07:00:00Z");

    private static final class MovableClock extends Clock {
        private volatile Instant now = NOW;

        @Override
        public Instant instant() {
            return now;
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        void advance(Duration by) {
            now = now.plus(by);
        }
    }

    private final MovableClock clock = new MovableClock();
    private FakeTimetableService service;
    private TransitousClient client;
    private DepartureCache cache;

    @BeforeEach
    void start() throws IOException {
        service = new FakeTimetableService(0);
        client = client("contact-fixture");
        cache = new DepartureCache(clock, client);
    }

    @AfterEach
    void stop() {
        client.close();
        service.close();
    }

    private TransitousClient client(String contact) {
        return new TransitousClient(clock, new ObjectMapper(), service.baseUrl() + "/", contact, "9.9");
    }

    private static TransitStopDto stopAt(String id) {
        return new TransitStopDto().id(id).name("Pentling Ortsmitte").lat(48.983227).lon(12.058329);
    }

    private static String entry(String trip, String planned, String real, String extra) {
        return """
                {"tripId": "%s", "displayName": "17", "mode": "BUS", "headsign": "Ziel %s",
                 "place": {"scheduledDeparture": "%s", "departure": "%s", "tz": "Europe/Berlin"}%s}"""
                .formatted(trip, trip, planned, real, extra.isEmpty() ? "" : ", " + extra);
    }

    private static String stopTimes(String... entries) {
        return "{\"place\": {\"name\": \"center\"}, \"stopTimes\": [" + String.join(",", entries) + "]}";
    }

    private static String oneDeparture(String trip) {
        return stopTimes(entry(trip, "2026-12-23T20:00:00Z", "2026-12-23T20:00:00Z", ""));
    }

    private static List<String> destinations(TransitLiveDto live) {
        return live.getDepartures().stream().map(TransitDepartureDto::getDestination).toList();
    }

    @Test
    void departuresCarryDelayCancellationAndRouteInExpectedOrder() {
        String delayed = """
                {"tripId": "late", "displayName": "17", "mode": "BUS", "headsign": "Regensburg Hbf",
                 "pickupDropoffType": "NORMAL",
                 "place": {"scheduledDeparture": "2026-12-23T07:05:00Z", "departure": "2026-12-23T07:12:00Z",
                           "scheduledTrack": "1", "track": "2", "tz": "Europe/Berlin"},
                 "nextStops": [{"name": "Kumpfmühl", "arrival": "2026-12-23T07:20:00Z"},
                               {"name": "without time"},
                               {"name": "Hauptbahnhof", "scheduledArrival": "2026-12-23T07:30:00Z"}]}""";
        String cancelled = """
                {"tripId": "gone", "routeShortName": "19", "mode": "BUS", "tripTo": {"name": "Matting"},
                 "cancelled": false, "tripCancelled": true, "pickupDropoffType": "NOT_ALLOWED",
                 "place": {"scheduledDeparture": "2026-12-23T07:10:00Z", "scheduledTrack": "B"}}""";
        String alightingOnly = entry("dropoff", "2026-12-23T07:11:00Z", "2026-12-23T07:11:00Z",
                "\"pickupDropoffType\": \"NOT_ALLOWED\"");
        service.answer(200, stopTimes(delayed, cancelled, alightingOnly), Map.of("Content-Encoding", "gzip"));

        TransitLiveDto live = cache.live(stopAt("de:1/a b"));

        assertEquals(NOW, live.getServerTime().toInstant());
        assertEquals(NOW, live.getAsOf().toInstant());
        assertEquals("Europe/Berlin", live.getTimeZone());
        assertEquals(List.of("Matting", "Regensburg Hbf"), destinations(live));

        TransitDepartureDto first = live.getDepartures().get(0);
        assertEquals("19", first.getLine());
        assertTrue(first.getCancelled());
        assertEquals("B", first.getPlatform());
        assertEquals(first.getScheduled(), first.getExpected());
        assertTrue(first.getStops().isEmpty(), "no route is not an error");

        TransitDepartureDto second = live.getDepartures().get(1);
        assertEquals(Instant.parse("2026-12-23T07:05:00Z"), second.getScheduled().toInstant());
        assertEquals(Instant.parse("2026-12-23T07:12:00Z"), second.getExpected().toInstant());
        assertEquals("2", second.getPlatform());
        assertEquals(List.of("Kumpfmühl", "Hauptbahnhof"), second.getStops().stream().map(c -> c.getName()).toList());

        FakeTimetableService.Request request = service.requests.get(0);
        assertEquals("/api/v6/stoptimes", request.path());
        assertEquals("de:1/a b", request.parameters().get("stopId"));
        assertEquals("48.983227,12.058329", request.parameters().get("center"));
        assertEquals("true", request.parameters().get("fetchStops"));
        assertEquals("gxp-backend/9.9 (contact-fixture)", request.userAgent());
        assertEquals("gzip", request.acceptEncoding());
    }

    @Test
    void theServiceIsAskedAgainOnlyAfterTwoMinutes() {
        service.answer(oneDeparture("a"));
        cache.live(stopAt("s"));
        clock.advance(Duration.ofSeconds(119));
        assertEquals(NOW, cache.live(stopAt("s")).getAsOf().toInstant());
        assertEquals(1, service.requests.size());

        service.answer(oneDeparture("b"));
        clock.advance(Duration.ofSeconds(1));
        assertEquals(List.of("Ziel b"), destinations(cache.live(stopAt("s"))));
        assertEquals(2, service.requests.size());
    }

    @Test
    void aClockSetBackDoesNotStopTheRefreshing() {
        service.answer(oneDeparture("a"));
        cache.live(stopAt("s"));
        service.answer(oneDeparture("b"));

        clock.advance(Duration.ofHours(-1));

        assertEquals(List.of("Ziel b"), destinations(cache.live(stopAt("s"))));
        assertEquals(2, service.requests.size());
    }

    @Test
    void anotherStopDoesNotGetTheHeldDepartures() {
        service.answer(oneDeparture("a"));
        cache.live(stopAt("s"));
        service.answer(oneDeparture("b"));

        assertEquals(List.of("Ziel b"), destinations(cache.live(stopAt("t"))));
    }

    @Test
    void whileOneCallerFetchesTheOthersGetWhatIsHeld() throws Exception {
        CountDownLatch arrived = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        service.handle(exchange -> {
            arrived.countDown();
            try {
                release.await(4, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            byte[] body = oneDeparture("a").getBytes();
            exchange.sendResponseHeaders(200, body.length);
            try (OutputStream out = exchange.getResponseBody()) {
                out.write(body);
            }
        });
        CompletableFuture<TransitLiveDto> first = CompletableFuture.supplyAsync(() -> cache.live(stopAt("s")));
        assertTrue(arrived.await(4, TimeUnit.SECONDS));

        assertNull(cache.live(stopAt("s")).getAsOf());
        release.countDown();

        assertEquals(List.of("Ziel a"), destinations(first.get(5, TimeUnit.SECONDS)));
        assertEquals(1, service.requests.size());
    }

    @Test
    void pastDeparturesDisappearFromTheHeldResult() {
        service.answer(stopTimes(
                entry("soon", "2026-12-23T07:01:00Z", "2026-12-23T07:01:00Z", ""),
                entry("delayed", "2026-12-23T06:55:00Z", "2026-12-23T07:03:00Z", "")));
        assertEquals(List.of("Ziel soon", "Ziel delayed"), destinations(cache.live(stopAt("s"))));

        clock.advance(Duration.ofSeconds(90));
        assertEquals(List.of("Ziel soon", "Ziel delayed"), destinations(cache.live(stopAt("s"))));

        clock.advance(Duration.ofSeconds(1));
        assertEquals(List.of("Ziel delayed"), destinations(cache.live(stopAt("s"))));
    }

    @Test
    void aFailureKeepsTheOldResultUntilItIsTwelveHoursOld() {
        service.answer(oneDeparture("a"));
        cache.live(stopAt("s"));
        service.answer(500, "boom", Map.of());

        clock.advance(Duration.ofHours(12));
        TransitLiveDto stale = cache.live(stopAt("s"));
        assertEquals(NOW, stale.getAsOf().toInstant());
        assertEquals(List.of("Ziel a"), destinations(stale));
        assertEquals(2, service.requests.size());

        clock.advance(Duration.ofSeconds(1));
        TransitLiveDto dropped = cache.live(stopAt("s"));
        assertNull(dropped.getAsOf());
        assertTrue(dropped.getDepartures().isEmpty());

        service.answer(oneDeparture("b"));
        clock.advance(Duration.ofSeconds(120));
        assertEquals(List.of("Ziel b"), destinations(cache.live(stopAt("s"))), "recovers by itself");
    }

    @Test
    void unusableAnswersKeepTheOldResult() {
        service.answer(oneDeparture("a"));
        cache.live(stopAt("s"));
        List<String> answers = List.of("<html>", "", "{\"error\": \"x\"}",
                "{\"stopTimes\": [{\"tripId\": \"x\", \"place\": {\"departure\": \"gestern\"}}]}",
                "{\"stopTimes\": [], \"padding\": \"" + "x".repeat(2 * 1024 * 1024) + "\"}");
        for (String answer : answers) {
            service.answer(answer);
            clock.advance(Duration.ofSeconds(120));
            assertEquals(List.of("Ziel a"), destinations(cache.live(stopAt("s"))));
        }
        // small on the wire, too large unpacked
        service.answer(200, answers.get(4), Map.of("Content-Encoding", "gzip"));
        clock.advance(Duration.ofSeconds(120));
        assertEquals(List.of("Ziel a"), destinations(cache.live(stopAt("s"))));
        assertEquals(2 + answers.size(), service.requests.size());
    }

    @Test
    void anAnswerThatStallsAfterTheHeadersIsGivenUp() {
        service.handle(exchange -> {
            exchange.sendResponseHeaders(200, 100);
            exchange.getResponseBody().write('{');
            exchange.getResponseBody().flush();
        });

        CompletableFuture<TransitLiveDto> live = CompletableFuture.supplyAsync(() -> cache.live(stopAt("s")));

        assertNull(live.orTimeout(8, TimeUnit.SECONDS).join().getAsOf());
    }

    @Test
    void redirectsAreNotFollowed() {
        service.answer(302, "", Map.of("Location", service.baseUrl() + "/elsewhere"));

        assertNull(cache.live(stopAt("s")).getAsOf());
        assertEquals(1, service.requests.size());
    }

    @Test
    void after429NothingIsAskedForAsLongAsTheServiceSays() {
        service.answer(429, "", Map.of("Retry-After", "300"));
        cache.live(stopAt("s"));
        service.answer(oneDeparture("a"));

        clock.advance(Duration.ofSeconds(299));
        assertNull(cache.live(stopAt("s")).getAsOf());
        assertThrows(TransitUnavailableException.class, () -> client.stops("Pentling", Optional.empty()));
        assertEquals(1, service.requests.size());

        clock.advance(Duration.ofSeconds(120));
        assertEquals(List.of("Ziel a"), destinations(cache.live(stopAt("s"))));
    }

    @Test
    void a429WithoutRetryAfterPausesForTenMinutes() {
        service.answer(429, "", Map.of());
        assertThrows(TransitUnavailableException.class, () -> client.stops("Pentling", Optional.empty()));
        service.answer("[]");

        clock.advance(Duration.ofSeconds(599));
        assertThrows(TransitUnavailableException.class, () -> client.stops("Pentling", Optional.empty()));
        assertEquals(1, service.requests.size());

        clock.advance(Duration.ofSeconds(1));
        cache.live(stopAt("s"));
        assertEquals(2, service.requests.size());
    }

    @Test
    void withoutAContactNothingIsSent() {
        TransitousClient silent = client("  ");
        service.answer(oneDeparture("a"));

        assertThrows(TransitUnavailableException.class, () -> silent.stops("Pentling", Optional.empty()));
        assertThrows(TransitUnavailableException.class, () -> silent.position("Pentling"));
        assertNull(new DepartureCache(clock, silent).live(stopAt("s")).getAsOf());
        assertTrue(service.requests.isEmpty());
        silent.close();
    }

    @Test
    void theSearchNamesTheAreaAndSkipsHitsThatCannotBeStored() throws Exception {
        service.answer("[" + FakeTimetableService.STOP_HIT + """
                , {"id": "no-position", "name": "x"}
                , {"id": "%s", "name": "id too long", "lat": 1, "lon": 2}
                , {"id": "city", "name": "%s", "lat": 1, "lon": 2,
                   "areas": [{"name": "Regensburg", "adminLevel": 6}]}]""".formatted("i".repeat(257),
                "n".repeat(201)));

        List<TransitStopDto> stops = client.stops("Orts & Mitte", Optional.of(new TransitousClient.Position(49, 12)));

        assertEquals(2, stops.size());
        assertEquals("Pentling, Landkreis Regensburg", stops.get(0).getArea());
        assertEquals(List.of("BUS"), stops.get(0).getModes());
        assertEquals("Regensburg", stops.get(1).getArea());
        assertEquals(200, stops.get(1).getName().length());

        Map<String, String> parameters = service.requests.get(0).parameters();
        assertEquals("Orts & Mitte", parameters.get("text"));
        assertEquals("STOP", parameters.get("type"));
        assertEquals("49.0,12.0", parameters.get("place"));
        assertEquals("10", parameters.get("placeBias"));
    }
}
