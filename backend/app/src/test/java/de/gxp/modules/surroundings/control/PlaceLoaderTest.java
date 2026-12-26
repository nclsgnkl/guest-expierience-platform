package de.gxp.modules.surroundings.control;

import static de.gxp.modules.surroundings.control.SurroundingsTables.await;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import java.util.function.Consumer;
import java.util.stream.Stream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import com.fasterxml.jackson.databind.ObjectMapper;

import de.gxp.infrastructure.testsupport.LogSweep;
import de.gxp.modules.surroundings.control.AreaStore.State;
import de.gxp.modules.surroundings.control.AreaStore.Status;
import de.gxp.modules.surroundings.control.PlaceImport.Limits;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** The loading of the places from the source to the table, against a fake source. */
@QuarkusTest
class PlaceLoaderTest {

    private static final Limits LIMITS = new Limits(50 << 20, 1000, 0, Duration.ofSeconds(20));
    private static final MapArea AREA = MapArea.around(50, 10);
    private static final MapArea WEST_ONLY = MapArea.around(50, 8);
    private static final String BUILD = "20261208.pmtiles";
    private static final String OLD = "261201";
    private static final String NEW = "261208";

    @Inject
    AreaStore store;

    @Inject
    ObjectMapper mapper;

    @Inject
    EntityManager entityManager;

    private final LogSweep logs = new LogSweep();
    private FakeMapServer server;
    private AreaLoader loader;

    @BeforeEach
    void start() throws IOException {
        SurroundingsTables.clear(entityManager);
        server = new FakeMapServer();
        loader = loader(LIMITS);
        logs.start();
    }

    @AfterEach
    void stop() {
        logs.stop();
        loader.close();
        server.close();
        SurroundingsTables.clear(entityManager);
    }

    /** The map fails, unless a test offers one. */
    private AreaLoader loader(Limits limits) {
        return new AreaLoader(store,
                new MapImport(store, mapper, server.url() + "builds.json", server.url(), "test",
                        new MapImport.Limits(50 << 20, 150_000, 0, Duration.ofSeconds(20))),
                new PlaceImport(store, mapper, server.url() + "index.json", "test", limits));
    }

    private static byte[] west(String date) {
        return new PbfFixture()
                .node(1, 50, 9.9, "amenity", "restaurant", "name", "Krone " + date, "phone", "030 12345", "addr:street",
                        "Markt", "opening_hours", "Mo-Fr 09:00-18:00")
                .node(2, 50, 10, "amenity", "cafe", "name", "Grenze " + date)
                .node(3, 50, 8, "shop", "books", "name", "Westen " + date)
                .file();
    }

    private static byte[] east(String date) {
        return new PbfFixture()
                .node(2, 50, 10, "amenity", "cafe", "name", "Grenze " + date)
                .node(4, 50, 10.1, "amenity", "bar", "name", "Osten " + date)
                .file();
    }

    private void offer(String date) {
        list(server.url());
        extract("west", date, west(date));
        extract("east", date, east(date));
    }

    private void list(String address) {
        server.extract("/index.json", ExtractsTest.list(
                ExtractsTest.region("west", "land", 5, 48, 10.1, 52).replace("\"pbf\":\"", "\"pbf\":\"" + address)
                        .replace("west\"}}", "west-latest.osm.pbf\"}}"),
                ExtractsTest.region("east", "land", 9.9, 48, 15, 52).replace("\"pbf\":\"", "\"pbf\":\"" + address)
                        .replace("east\"}}", "east-latest.osm.pbf\"}}")).getBytes());
    }

    private void extract(String region, String date, byte[] content) {
        String dated = "/" + region + "-" + date + ".osm.pbf";
        server.redirect("/" + region + "-latest.osm.pbf", dated);
        server.extract(dated, content);
    }

    private void run(MapArea area) {
        assertTrue(loader.start(SurroundingsTables.order(area), () -> { }));
        await(() -> !loader.loading());
    }

    private State state() {
        return loader.state(AreaPart.PLACES);
    }

    /** Of the loaded data. */
    private List<String> stored() {
        return QuarkusTransaction.requiringNew().call(() -> entityManager
                .createNativeQuery("select name from surroundings_place where not gone order by id", String.class)
                        .getResultList()
                .stream().map(Object::toString).toList());
    }

    private void assertHolds(String date) {
        assertEquals(List.of("Krone " + date, "Grenze " + date, "Osten " + date), stored());
        assertEquals("east-" + date + ",west-" + date, state().source());
        assertEquals(AREA.key(), state().area());
        assertNotNull(state().loadedAt());
    }

    private static List<Path> downloads() throws IOException {
        List<Path> left = new ArrayList<>();
        try (DirectoryStream<Path> files = Files.newDirectoryStream(Path.of(System.getProperty("java.io.tmpdir")),
                "gxp-places-*")) {
            files.forEach(left::add);
        }
        return left;
    }

    private List<String> sent() {
        return server.sent.stream().filter(path -> path.endsWith(".pbf")).sorted().toList();
    }

    @Test
    void storesThePlacesOfTheAreaFromBothSidesOfTheBorder() throws IOException {
        offer(NEW);

        run(AREA);

        assertHolds(NEW);
        assertEquals(Status.FINISHED, state().status());
        assertEquals(List.of(), downloads());
        Object[] krone = (Object[]) QuarkusTransaction.requiringNew().call(() -> entityManager.createNativeQuery(
                "select id, search, category, lat, lon, address, phone, cast(hours -> 0 as text), hours -> 6 = '[]'"
                        + " from surroundings_place where id = 'node/1'").getSingleResult());
        assertEquals(List.of("node/1", "krone 261208", "restaurants", 50.0, 9.9, "Markt", "030 12345",
                "[\"09:00-18:00\"]", true), Arrays.asList(krone));
    }

    @Test
    void theSameExtractsOfTheSameAreaAreNotLoadedAgain() {
        offer(NEW);
        run(AREA);
        Instant loadedAt = state().loadedAt();
        server.sent.clear();

        run(AREA);
        assertEquals(List.of(), sent());
        assertHolds(NEW);
        assertEquals(loadedAt, state().loadedAt());
        assertEquals(Status.FINISHED, state().status());

        run(WEST_ONLY);
        assertEquals(List.of("/west-261208.osm.pbf"), sent());
        assertEquals(List.of("Westen 261208"), stored());
    }

    @Test
    void newerExtractsReplaceThePlaces() {
        offer(OLD);
        run(AREA);
        offer(NEW);

        run(AREA);

        assertHolds(NEW);
    }

    static Stream<Arguments> failures() {
        return Stream.of(
                failure("no list", LoadException.INVALID, test -> test.server.extract("/index.json",
                        "<html>".getBytes())),
                failure("list on another server", LoadException.DOWNLOAD_FAILED,
                        test -> test.server.redirect("/index.json", "http://localhost/index.json")),
                failure("extract on another server", LoadException.INVALID, test -> test.list("http://localhost/")),
                failure("unreadable address", LoadException.INVALID, test -> test.list("http://[/")),
                failure("sent to another server", LoadException.INVALID, test -> test.server.redirect(
                        "/east-latest.osm.pbf", "http://localhost/east-261208.osm.pbf")),
                failure("sent to another file", LoadException.INVALID, test -> test.server.redirect(
                        "/east-latest.osm.pbf", "/west-261208.osm.pbf")),
                failure("unreadable redirect", LoadException.INVALID, test -> test.server.redirect(
                        "/east-latest.osm.pbf", "http://[")),
                failure("extract gone", LoadException.DOWNLOAD_FAILED, test -> test.server.redirect(
                        "/east-latest.osm.pbf", "/east-261209.osm.pbf")),
                failure("server error", LoadException.DOWNLOAD_FAILED, test -> test.server.whole(
                        (exchange, file) -> exchange.sendResponseHeaders(503, -1))),
                failure("connection cut", LoadException.DOWNLOAD_FAILED, test -> test.server.whole(
                        (exchange, file) -> {
                            exchange.sendResponseHeaders(200, file.length);
                            exchange.getResponseBody().write(file, 0, file.length / 2);
                            exchange.getResponseBody().flush();
                        })),
                failure("shorter than announced", LoadException.DOWNLOAD_FAILED, test -> test.server.whole(
                        (exchange, file) -> FakeMapServer.answer(exchange, Arrays.copyOf(file, file.length / 2)))),
                failure("endless", LoadException.DOWNLOAD_FAILED,
                        test -> test.server.whole((exchange, file) -> FakeMapServer.endless(exchange))),
                failure("second extract broken", LoadException.INVALID,
                        test -> test.extract("east", NEW, new byte[5000])),
                failure("nothing in the area", LoadException.INVALID, test -> {
                    test.extract("west", NEW, new PbfFixture().file());
                    test.extract("east", NEW, new PbfFixture().file());
                }));
    }

    private static Arguments failure(String name, String code, Consumer<PlaceLoaderTest> breaks) {
        return Arguments.of(name, code, breaks);
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("failures")
    void aFailureKeepsTheOldPlaces(String name, String code, Consumer<PlaceLoaderTest> breaks) throws IOException {
        offer(OLD);
        run(AREA);
        offer(NEW);
        breaks.accept(this);
        logs.clear();

        run(AREA);

        assertEquals(code, state().error());
        assertEquals(Status.FAILED, state().status());
        assertHolds(OLD);
        assertEquals(List.of(), downloads());
        String logged = logs.describe();
        assertTrue(logged.contains("places failed: " + code), logged);
        assertFalse(logged.contains(AREA.key()) || logged.contains("127.0.0.1") || logged.contains("localhost")
                || logged.contains("west") || logged.contains("east"), logged);
    }

    static Stream<Arguments> limits() {
        return Stream.of(
                Arguments.of(LoadException.TOO_LARGE, new Limits(100, 1000, 0, Duration.ofSeconds(20))),
                Arguments.of(LoadException.TOO_LARGE, new Limits(50 << 20, 2, 0, Duration.ofSeconds(20))),
                Arguments.of(LoadException.INSUFFICIENT_SPACE,
                        new Limits(50 << 20, 1000, Long.MAX_VALUE, Duration.ofSeconds(20))));
    }

    @ParameterizedTest
    @MethodSource("limits")
    void aLimitKeepsTheOldPlaces(String code, Limits limits) throws IOException {
        offer(OLD);
        run(AREA);
        offer(NEW);
        loader.close();
        loader = loader(limits);

        run(AREA);

        assertEquals(code, state().error());
        assertHolds(OLD);
        assertEquals(List.of(), downloads());
    }

    @Test
    void thePlacesAreRenewedThoughTheMapFails() {
        offer(NEW);

        run(AREA);

        assertEquals(Status.FAILED, loader.state(AreaPart.MAP).status());
        assertHolds(NEW);
    }

    @Test
    void theMapIsRenewedThoughThePlacesFail() throws LoadException {
        server.file(BUILD, PmtilesFixture.archive(AREA.tiles(150_000), BUILD));
        server.builds("[{\"key\":\"" + BUILD + "\",\"version\":\"4.15.2\"}]");

        run(AREA);

        assertEquals(Status.FINISHED, loader.state(AreaPart.MAP).status());
        assertEquals(BUILD, loader.state(AreaPart.MAP).source());
        assertEquals(Status.FAILED, state().status());
    }

    /** The file has no name any more while it is loaded, so that nothing is left of it whatever happens. */
    @Test
    void aStopWhileLoadingLeavesNoFileAndTheOldPlaces() throws IOException {
        offer(OLD);
        run(AREA);
        offer(NEW);
        server.sent.clear();
        server.whole((exchange, file) -> {
            exchange.sendResponseHeaders(200, file.length);
            exchange.getResponseBody().write(file, 0, 10);
            exchange.getResponseBody().flush();
            try {
                Thread.sleep(5000);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        });
        assertTrue(loader.start(SurroundingsTables.order(AREA), () -> { }));
        await(() -> !sent().isEmpty());
        assertEquals(List.of(), downloads());

        loader.close();
        AreaLoader stopped = loader;
        await(() -> !stopped.loading());
        loader = loader(LIMITS);

        assertEquals(LoadException.INTERRUPTED, state().error());
        assertHolds(OLD);
        assertEquals(List.of(), downloads());

        server.whole(FakeMapServer::answer);
        run(AREA);
        assertHolds(NEW);
    }

    /** What is stored of the manager's places, in the order of their ids. */
    private String known() {
        return QuarkusTransaction.requiringNew().call(() -> (String) entityManager.createNativeQuery(
                "select string_agg(id || ' ' || name || case when gone then ' gone' else '' end"
                        + " || coalesce(' = ' || same_as, ''), ', ' order by id) from surroundings_place")
                .getSingleResult());
    }

    private void runKeeping(String... kept) {
        assertTrue(loader.start(new AreaLoader.Order(AREA, EnumSet.of(AreaPart.PLACES), false, () -> Set.of(kept)),
                () -> { }));
        await(() -> !loader.loading());
        assertNull(state().error());
    }

    @Test
    void aPlaceTheManagerNamesStaysKnownAndComesBack() {
        list(server.url());
        extract("east", OLD, new PbfFixture().file());
        extract("west", OLD, new PbfFixture()
                .node(1, 50, 9.9, "amenity", "cafe", "name", "Krone", "phone", "030 12345")
                .node(2, 50, 9.9, "amenity", "bar", "name", "Bar").file());
        runKeeping();
        extract("west", NEW, new PbfFixture().node(3, 50, 9.9, "amenity", "cafe", "name", "Neu").file());

        runKeeping("node/1", "node/9");
        assertEquals("node/1 Krone gone, node/2 Bar gone, node/3 Neu", known());
        assertEquals("030 12345", store.places(List.of("node/1")).get("node/1").place().phone());

        extract("west", "261215", new PbfFixture().node(1, 50, 9.9, "amenity", "cafe", "name", "Krone 2").file());
        runKeeping("node/1", "node/9");
        assertEquals("node/1 Krone 2, node/3 Neu gone", known());

        extract("west", "261222", new PbfFixture().node(3, 50, 9.9, "amenity", "cafe", "name", "Neu").file());
        runKeeping();
        assertEquals("node/1 Krone 2 gone, node/3 Neu", known());

        extract("west", "261229", new PbfFixture().node(3, 50, 9.9, "amenity", "cafe", "name", "Neu").file());
        runKeeping();
        assertEquals("node/3 Neu", known());
    }

    /** What often happens to a place in OpenStreetMap. */
    @Test
    void aPointThatBecameABuildingIsStillThePlace() {
        list(server.url());
        extract("east", OLD, new PbfFixture().file());
        PbfFixture both = new PbfFixture()
                .node(1, 50, 9.9, "amenity", "cafe", "name", "Krone")
                .node(11, 50.0002, 9.9001).node(12, 50.0004, 9.9003)
                .way(2, List.of(11L, 12L), "amenity", "cafe", "name", "KRONE", "opening_hours", "09:00-18:00");
        extract("west", OLD, both.file());
        runKeeping("node/1");
        assertEquals("node/1 Krone, way/2 KRONE = node/1", known());

        extract("west", NEW, new PbfFixture().node(11, 50.0002, 9.9001).node(12, 50.0004, 9.9003)
                .way(2, List.of(11L, 12L), "amenity", "cafe", "name", "Krone neu", "phone", "030 1").file());
        runKeeping("node/1");
        assertEquals("node/1 Krone gone, way/2 Krone neu", known());
        assertNotNull(store.places(List.of("node/1")).get("node/1").place().hours());

        extract("west", "261215", new PbfFixture().node(11, 50.0002, 9.9001).node(12, 50.0004, 9.9003)
                .way(2, List.of(11L, 12L), "amenity", "cafe", "name", "Krone", "phone", "030 1").file());
        runKeeping("node/1");
        assertEquals("node/1 Krone gone = way/2, way/2 Krone", known());
        assertNull(store.places(List.of("way/2")).get("way/2").place().hours());
    }
}
