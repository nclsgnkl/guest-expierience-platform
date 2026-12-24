package de.gxp.modules.weather.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.stream.IntStream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class StationCatalogueTest {

    private static final Duration LONG = Duration.ofDays(7);
    private static final Duration TIMEOUT = Duration.ofSeconds(1);
    private static final int BYTES = 5000;

    private FakeWeatherServer server;

    @BeforeEach
    void start() throws IOException {
        server = new FakeWeatherServer(0);
    }

    @AfterEach
    void stop() {
        server.close();
    }

    private StationCatalogue catalogue(Duration keep, Duration retryAfter) {
        return catalogue(server.url(), keep, retryAfter);
    }

    private static StationCatalogue catalogue(String url, Duration keep, Duration retryAfter) {
        return new StationCatalogue(url, "gxp-backend/9.9",
                new StationCatalogue.Limits(keep, retryAfter, TIMEOUT, BYTES));
    }

    @Test
    void loadsOnceAndHoldsTheList() {
        StationCatalogue catalogue = catalogue(LONG, Duration.ZERO);
        assertEquals(0, server.requests.size(), "nothing is loaded before a search");

        assertEquals(17, catalogue.stations().size());
        assertEquals(17, catalogue.stations().size());

        assertEquals(1, server.requests.size());
        assertTrue(server.requests.getFirst().contains("gxp-backend/9.9"));
    }

    @Test
    void anOldListIsReplaced() {
        StationCatalogue catalogue = catalogue(Duration.ZERO, Duration.ZERO);
        catalogue.stations();
        server.serve("10776 ---- REGENSBURG            49.02   12.06   365".getBytes());

        assertEquals(1, catalogue.stations().size());
    }

    @Test
    void anOldListServesOnWhileTheSourceIsDownAndTheSourceIsLeftAlone() {
        StationCatalogue catalogue = catalogue(Duration.ZERO, LONG);
        catalogue.stations();
        server.fail(500);

        assertEquals(17, catalogue.stations().size());
        assertEquals(17, catalogue.stations().size());

        assertEquals(2, server.requests.size());
    }

    @Test
    void withoutAnyListTheNextSearchTriesAgain() {
        StationCatalogue catalogue = catalogue(LONG, LONG);
        server.fail(503);
        assertEquals(List.of(), catalogue.stations());

        server.serve(FakeWeatherServer.stations());

        assertEquals(17, catalogue.stations().size());
    }

    @Test
    void anAnswerThatIsNoListOrTooLargeIsNone() {
        StationCatalogue catalogue = catalogue(LONG, LONG);
        server.serve("<html><body>Wartungsarbeiten</body></html>".getBytes());
        assertEquals(List.of(), catalogue.stations());

        byte[] large = new byte[BYTES + 1];
        System.arraycopy(FakeWeatherServer.stations(), 0, large, 0, FakeWeatherServer.stations().length);
        server.serve(large);
        assertEquals(List.of(), catalogue.stations());

        assertEquals(List.of(), catalogue("no address", LONG, LONG).stations());
    }

    @Test
    void aBodyThatStallsIsGivenUpOnceForAllWhoWait() throws Exception {
        CountDownLatch asked = new CountDownLatch(1);
        server.handle(exchange -> {
            exchange.sendResponseHeaders(200, 50);
            exchange.getResponseBody().write('x');
            exchange.getResponseBody().flush();
            asked.countDown();
        });
        StationCatalogue catalogue = catalogue(LONG, LONG);
        Instant start = Instant.now();

        try (ExecutorService searches = Executors.newCachedThreadPool()) {
            CompletableFuture<List<Stations.Station>> first =
                    CompletableFuture.supplyAsync(catalogue::stations, searches);
            asked.await();
            List<CompletableFuture<List<Stations.Station>>> others = IntStream.range(0, 5)
                    .mapToObj(i -> CompletableFuture.supplyAsync(catalogue::stations, searches))
                    .toList();
            assertEquals(List.of(), first.get());
            for (CompletableFuture<List<Stations.Station>> other : others) {
                assertEquals(List.of(), other.get());
            }
        }

        assertEquals(1, server.requests.size());
        assertTrue(Duration.between(start, Instant.now()).toSeconds() < 5);
    }
}
