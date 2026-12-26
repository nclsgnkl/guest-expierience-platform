package de.gxp.modules.surroundings.control;

import static de.gxp.modules.surroundings.control.SurroundingsTables.await;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.stream.IntStream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;

import de.gxp.api.model.SurroundingsModuleContentDto;
import de.gxp.api.model.SurroundingsPartDto;
import de.gxp.api.model.SurroundingsPositionDto;
import de.gxp.modules.surroundings.control.AreaStore.Status;
import de.gxp.modules.surroundings.control.AreaUpdates.Waits;
import de.gxp.modules.surroundings.control.AreaUpdates.Wish;
import de.gxp.modulespi.ModuleContentStore;
import de.gxp.modulespi.SectionModule;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.ws.rs.WebApplicationException;

/** When the box loads, against a fake source that has places and, unless a test offers one, no map. */
@QuarkusTest
class AreaUpdatesTest {

    private static final MapArea AREA = MapArea.around(50, 10);
    private static final MapArea OTHER = MapArea.around(40, 10);
    /** As in production, only that the night's renewal comes at once. */
    private static final Waits WAITS = new Waits(Waits.DEFAULT.retry(), Waits.DEFAULT.maxRetry(),
            Waits.DEFAULT.renew(), Waits.DEFAULT.ask(), Duration.ofMillis(1), Duration.ofMillis(2));
    private static final byte[] EXTRACT = new PbfFixture()
            .node(1, 50, 10, "amenity", "cafe", "name", "Krone")
            .node(2, 40, 10, "amenity", "cafe", "name", "Süden").file();

    @Inject
    AreaStore store;

    @Inject
    ObjectMapper mapper;

    @Inject
    EntityManager entityManager;

    private FakeMapServer server;
    private AreaLoader loader;
    private AreaUpdates updates;
    private volatile Duration ahead = Duration.ZERO;
    private volatile Wish wish = new Wish(AREA, true, Set.of());

    @BeforeEach
    void start() throws IOException {
        SurroundingsTables.clear(entityManager);
        server = new FakeMapServer();
        server.places("261208", EXTRACT);
        boot(WAITS, true);
    }

    @AfterEach
    void stop() {
        updates.close();
        loader.close();
        server.close();
        SurroundingsTables.clear(entityManager);
    }

    private void boot(Waits waits, boolean withPlaces) {
        loader = new AreaLoader(store,
                new MapImport(store, mapper, server.url() + "builds.json", server.url(), "test",
                        new MapImport.Limits(50 << 20, 150_000, 0, Duration.ofSeconds(20))),
                withPlaces ? new PlaceImport(store, mapper, server.url() + "index.json", "test",
                        new PlaceImport.Limits(50 << 20, 1000, 0, Duration.ofSeconds(20))) : null);
        updates = new AreaUpdates(loader, new Clock() {
            @Override
            public ZoneId getZone() {
                return ZoneId.of("UTC");
            }

            @Override
            public Clock withZone(ZoneId zone) {
                return this;
            }

            @Override
            public Instant instant() {
                return Instant.now().plus(ahead);
            }
        }, waits);
    }

    private void restart() {
        updates.close();
        loader.close();
        boot(WAITS, true);
    }

    private void offerMap() {
        try {
            server.file("20261208.pmtiles", PmtilesFixture.archive(AREA.tiles(150_000), "map"));
        } catch (LoadException e) {
            throw new AssertionError(e);
        }
        server.builds("[{\"key\":\"20261208.pmtiles\",\"version\":\"4.15.2\"}]");
    }

    /** What a check at that time asks the source for: {@code map}, {@code places}. */
    private List<String> loadedBy(Runnable check) {
        server.requests.clear();
        check.run();
        await(() -> !loader.loading());
        return server.requests.stream().map(FakeMapServer.Request::path)
                .map(path -> path.equals("/builds.json") ? "map" : path.equals("/index.json") ? "places" : "")
                .filter(part -> !part.isEmpty()).toList();
    }

    private List<String> check() {
        return loadedBy(() -> updates.check(() -> wish));
    }

    private List<String> night() {
        return loadedBy(() -> {
            updates.renewTonight(() -> wish);
            // it comes on the timer's thread
            try {
                Thread.sleep(200);
            } catch (InterruptedException e) {
                throw new IllegalStateException(e);
            }
        });
    }

    @Test
    void aPositionLoadsBothPartsAndThenNothingMore() {
        offerMap();

        assertEquals(List.of("map", "places"), check());
        assertEquals(AREA.key(), loader.state(AreaPart.MAP).area());
        assertEquals(AREA.key(), loader.state(AreaPart.PLACES).area());

        assertEquals(List.of(), check());
        restart();
        assertEquals(List.of(), check());
    }

    /** A backup leaves the tiles out and keeps the rest. */
    @Test
    void afterARestoreTheMapIsLoadedAgainByItself() {
        offerMap();
        check();
        withoutTiles();
        restart();

        assertNull(loader.state(AreaPart.MAP).area());
        assertEquals(List.of("map"), check());
        assertEquals(AREA.key(), loader.state(AreaPart.MAP).area());
        assertEquals(List.of(), check());

        // the source is down after the next one: a failure like any other, not one try after the other
        withoutTiles();
        server.builds("[]");
        restart();
        assertEquals(List.of("map"), check());
        assertEquals(Status.FAILED, loader.state(AreaPart.MAP).status());
        assertNull(loader.state(AreaPart.MAP).loadedAt());
        restart();
        assertEquals(List.of(), check());
    }

    private void withoutTiles() {
        QuarkusTransaction.requiringNew()
                .run(() -> entityManager.createNativeQuery("delete from surroundings_tile").executeUpdate());
    }

    @Test
    void withoutAPositionOrAutomaticUpdatesNothingIsLoaded() {
        wish = new Wish(null, true, Set.of());
        assertEquals(List.of(), check());
        assertEquals(List.of(), night());

        wish = new Wish(AREA, false, Set.of());
        assertEquals(List.of(), check());
        assertEquals(List.of(), night());

        assertEquals(List.of("map", "places"), loadedBy(() -> updates.ask(() -> wish)));
        ahead = Duration.ofDays(30);
        assertEquals(List.of(), check());
        assertEquals(List.of(), night());
    }

    @Test
    void anotherAreaIsLoadedAtOnceAlsoWhenItCameDuringARun() {
        server.hold();
        updates.check(() -> wish);
        await(() -> !server.requests.isEmpty());

        wish = new Wish(OTHER, true, Set.of());
        updates.check(() -> wish);
        server.release();

        await(() -> OTHER.key().equals(loader.state(AreaPart.PLACES).area()) && !loader.loading());
        assertEquals("Süden", store.places(List.of("node/2")).get("node/2").place().name());
        assertEquals(OTHER.key(), loader.state(AreaPart.MAP).tried());
    }

    @Test
    void aFailedPartIsTriedAgainAfterEverLongerTimesAlsoAcrossRestarts() {
        assertEquals(List.of("map", "places"), check());
        for (int hours : new int[] { 1, 2, 4, 8, 16, 24, 24 }) {
            // the end of the last run is stored by the real clock
            Instant ended = loader.state(AreaPart.MAP).endedAt();
            assertEquals(ended.plus(Duration.ofHours(hours)), updates.retryAt(loader.state(AreaPart.MAP)));
            restart();
            ahead = Duration.ofHours(hours).minusMinutes(1);
            assertEquals(List.of(), check(), hours + " h");
            ahead = Duration.ofHours(hours).plusMinutes(1);
            assertEquals(List.of("map"), check(), hours + " h");
        }

        offerMap();
        ahead = Duration.ofDays(2);
        assertEquals(List.of("map"), check());
        assertEquals(0, loader.state(AreaPart.MAP).attempts());
    }

    @Test
    void theTimerTriesAgainByItself() {
        updates.close();
        boot(new Waits(Duration.ofMillis(300), Duration.ofDays(1), Duration.ofDays(7), Duration.ofHours(1),
                Duration.ofDays(1), Duration.ofDays(1)), true);
        check();
        offerMap();

        await(() -> loader.state(AreaPart.MAP).status() == Status.FINISHED);
    }

    @Test
    void aRunCutOffByARestartIsNoReasonToStartAtOnce() {
        server.hold();
        updates.check(() -> wish);
        await(() -> !server.requests.isEmpty());
        AreaLoader stopped = loader;
        restart();
        await(() -> !stopped.loading());
        server.release();

        assertEquals(Status.FAILED, loader.state(AreaPart.MAP).status());
        // the places were never tried
        assertEquals(List.of("places"), check());
        ahead = Duration.ofMinutes(61);
        assertEquals(List.of("map"), check());
    }

    @Test
    void aNightRenewsWhatIsAWeekOld() {
        offerMap();
        check();

        ahead = Duration.ofDays(5);
        assertEquals(List.of(), night());
        ahead = Duration.ofDays(7).minusHours(2);
        assertEquals(List.of(), check());
        server.places("261215", new PbfFixture().node(1, 50, 10, "amenity", "cafe", "name", "Krone 2").file());
        assertEquals(List.of("map", "places"), night());
        assertEquals("Krone 2", store.places(List.of("node/1")).get("node/1").place().name());
    }

    @Test
    void aManagerCanAskOncePerHourAndNotDuringARun() throws Exception {
        assertStatus(409, "surroundings-position-missing", () -> updates.ask(() -> new Wish(null, true, Set.of())));

        server.hold();
        CountDownLatch together = new CountDownLatch(1);
        List<Future<Boolean>> asked;
        try (ExecutorService managers = Executors.newFixedThreadPool(4)) {
            asked = IntStream.range(0, 4).mapToObj(i -> managers.submit(() -> {
                together.await();
                try {
                    updates.ask(() -> wish);
                    return true;
                } catch (WebApplicationException e) {
                    assertEquals(409, e.getResponse().getStatus());
                    return false;
                }
            })).toList();
            together.countDown();
        }
        int started = 0;
        for (Future<Boolean> one : asked) {
            started += one.get() ? 1 : 0;
        }
        assertEquals(1, started);
        server.release();
        await(() -> !loader.loading());

        ahead = Duration.ofMinutes(30);
        restart();
        WebApplicationException early =
                assertStatus(429, "surroundings-update-too-soon", () -> updates.ask(() -> wish));
        long wait = Long.parseLong(early.getResponse().getHeaderString("Retry-After"));
        assertTrue(wait > 25 * 60 && wait <= 30 * 60 + 1, "" + wait);

        ahead = Duration.ofMinutes(61);
        assertEquals(List.of("map", "places"), loadedBy(() -> updates.ask(() -> wish)));
    }

    /** What the box loads by itself does not count: a manager may ask right after an error. */
    @Test
    void aManagerNeedNotWaitForTheNextTry() {
        check();
        offerMap();

        assertEquals(List.of("map", "places"), loadedBy(() -> updates.ask(() -> wish)));
        assertEquals(Status.FINISHED, loader.state(AreaPart.MAP).status());
    }

    private static WebApplicationException assertStatus(int status, String code, Runnable request) {
        WebApplicationException refused = assertThrows(WebApplicationException.class, request::run);
        assertEquals(status, refused.getResponse().getStatus());
        assertTrue(refused.getResponse().getEntity().toString().contains(code));
        return refused;
    }

    @Test
    void aRunThatCouldNotStoreAnythingIsNotRepeatedAtOnce() {
        check();
        SurroundingsTables.clear(entityManager);

        assertEquals(List.of(), check());
        ahead = Duration.ofMinutes(61);
        assertEquals(List.of("map", "places"), check());
    }

    @Test
    void withoutASourceThePlacesAreLeftOutAndThatIsNoError() {
        updates.close();
        loader.close();
        boot(WAITS, false);
        offerMap();

        assertEquals(List.of("map"), check());
        assertEquals(Status.FINISHED, loader.state(AreaPart.MAP).status());
        ahead = Duration.ofDays(8);
        assertEquals(List.of("map"), night());
        assertEquals(List.of("map"), loadedBy(() -> updates.ask(() -> wish)));
        assertNull(loader.state(AreaPart.PLACES).status());

        SurroundingsModuleControl unconfigured =
                new SurroundingsModuleControl(new ContentOf(new SurroundingsModuleContentDto()
                .position(new SurroundingsPositionDto().lat(50.0).lon(10.0))), null, null,
                        store, loader, updates, null);
        assertEquals(SurroundingsPartDto.StateEnum.SOURCE_NOT_CONFIGURED, unconfigured.state().getPlaces().getState());
        assertNull(unconfigured.state().getPlaces().getError());
        assertEquals(SurroundingsPartDto.StateEnum.FINISHED, unconfigured.state().getMap().getState());
        assertNotNull(unconfigured.state().getMap().getLoadedAt());
    }

    private record ContentOf(Object content) implements ModuleContentStore {

        @Override
        public <C> Optional<C> read(SectionModule<C> module) {
            return Optional.of(module.contentClass().cast(content));
        }

        @Override
        public <C> void write(SectionModule<C> module, C replaced, String ifMatch) {
            throw new UnsupportedOperationException();
        }
    }

    @Test
    void theSourceOfThePlacesHasNoDefault() {
        for (Optional<String> url : List.of(Optional.<String>empty(), Optional.of(" "))) {
            try (Closing unset = new Closing(new AreaLoader(store, mapper, Optional.empty(), Optional.empty(), url,
                    "test"))) {
                assertFalse(unset.loader().offers(AreaPart.PLACES));
                assertTrue(unset.loader().offers(AreaPart.MAP));
            }
        }
    }

    private record Closing(AreaLoader loader) implements AutoCloseable {

        @Override
        public void close() {
            loader.close();
        }
    }
}
