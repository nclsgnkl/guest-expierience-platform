package de.gxp.modules.umgebung.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.TreeMap;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import java.util.stream.Stream;
import java.util.zip.GZIPInputStream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import com.fasterxml.jackson.databind.ObjectMapper;

import de.gxp.infrastructure.testsupport.LogSweep;
import de.gxp.modules.umgebung.control.AreaStore.State;
import de.gxp.modules.umgebung.control.AreaStore.Status;
import de.gxp.modules.umgebung.control.MapImport.Limits;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** The loading of the map from the source to the tables, against a fake source. */
@QuarkusTest
class AreaLoaderTest {

    private static final Limits LIMITS = new Limits(50 << 20, 150_000, 0, Duration.ofSeconds(20));
    private static final MapArea AREA = MapArea.around(51.83, 10.78);
    private static final MapArea OTHER = MapArea.around(53.6, 10.8);
    private static final String OLD = "20261201.pmtiles";
    private static final String NEW = "20261208.pmtiles";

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
        clear();
        server = new FakeMapServer();
        loader = loader(LIMITS);
        logs.start();
    }

    @AfterEach
    void stop() {
        logs.stop();
        loader.close();
        server.close();
        clear();
    }

    private void clear() {
        QuarkusTransaction.requiringNew().run(() -> List.of("umgebung_part", "umgebung_tile")
                .forEach(table -> entityManager.createNativeQuery("delete from " + table).executeUpdate()));
    }

    private AreaLoader loader(Limits limits) {
        return new AreaLoader(store, new MapImport(store, mapper, server.url() + "builds.json", server.url(), "test",
                limits), new PlaceImport(store, mapper, "http://127.0.0.1:1/", "test", PlaceImport.Limits.DEFAULT));
    }

    private static List<Tile> tiles(MapArea area) {
        try {
            return area.tiles(LIMITS.tiles());
        } catch (LoadException e) {
            throw new AssertionError(e);
        }
    }

    private static String entry(String build, String version) {
        return "{\"key\":\"" + build + "\",\"size\":1,\"version\":\"" + version + "\"}";
    }

    /** Offers the build with the tiles of both areas. */
    private void offer(String build) {
        Set<Tile> tiles = new HashSet<>(tiles(AREA));
        tiles.addAll(tiles(OTHER));
        server.file(build, PmtilesFixture.archive(tiles, build));
        server.builds("[" + entry(build, "4.15.2") + "]");
    }

    private void run(MapArea area) {
        assertTrue(loader.start(area));
        await(() -> !loader.loading());
    }

    private static void await(BooleanSupplier condition) {
        Instant giveUp = Instant.now().plus(Duration.ofSeconds(30));
        while (!condition.getAsBoolean() && Instant.now().isBefore(giveUp)) {
            try {
                Thread.sleep(10);
            } catch (InterruptedException e) {
                throw new IllegalStateException(e);
            }
        }
        assertTrue(condition.getAsBoolean(), "waited in vain");
    }

    private State state() {
        return loader.state(AreaPart.MAP);
    }

    private long storedTiles() {
        return QuarkusTransaction.requiringNew().call(() -> ((Number) entityManager
                .createNativeQuery("select count(*) from umgebung_tile").getSingleResult()).longValue());
    }

    /** {@code null} without the tile. */
    private String stored(Tile tile) throws IOException {
        List<?> rows = QuarkusTransaction.requiringNew().call(() -> entityManager
                .createNativeQuery("select data from umgebung_tile where z = :z and x = :x and y = :y")
                .setParameter("z", tile.z()).setParameter("x", tile.x()).setParameter("y", tile.y())
                .getResultList());
        if (rows.isEmpty()) {
            return null;
        }
        try (GZIPInputStream in = new GZIPInputStream(new ByteArrayInputStream((byte[]) rows.getFirst()))) {
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    private void assertHolds(MapArea area, String build) throws IOException {
        List<Tile> tiles = tiles(area);
        assertEquals(tiles.size(), storedTiles());
        for (Tile tile : List.of(tiles.getFirst(), tiles.get(tiles.size() / 2), tiles.getLast())) {
            assertEquals(PmtilesFixture.text(tile, build), stored(tile));
        }
        assertEquals(area.key(), state().area());
        assertEquals(build, state().source());
        assertNotNull(state().loadedAt());
    }

    private static List<Path> downloads() throws IOException {
        List<Path> left = new ArrayList<>();
        try (DirectoryStream<Path> files = Files.newDirectoryStream(Path.of(System.getProperty("java.io.tmpdir")),
                "gxp-map-*")) {
            files.forEach(left::add);
        }
        return left;
    }

    @Test
    void nothingIsKnownBeforeTheFirstRun() {
        assertEquals(State.NONE, state());
    }

    @Test
    void storesTheTilesOfTheAreaAndNoOthers() throws IOException {
        List<Path> before = downloads();
        offer(NEW);

        run(AREA);

        assertHolds(AREA, NEW);
        assertNull(stored(tiles(OTHER).getLast()));
        assertEquals(Status.FINISHED, state().status());
        assertNull(state().error());
        assertNotNull(state().endedAt());
        assertEquals(before, downloads());
    }

    @Test
    void takesTheNewestBuildTheScreenUnderstands() throws IOException {
        offer(NEW);
        server.builds("[" + String.join(",", entry(NEW, "4.15.2"), entry(OLD, "4.15.1"), entry("20261209.pmtiles",
                "5.0.0"), entry("../20261210.pmtiles", "4.15.2"), entry("latest.pmtiles", "4.15.2"), "{}", "7")
                + "]");

        run(AREA);

        assertHolds(AREA, NEW);
    }

    @Test
    void aTileTheSourceLacksIsLeftOut() throws IOException {
        List<Tile> tiles = new ArrayList<>(tiles(AREA));
        Tile missing = tiles.removeLast();
        server.file(NEW, PmtilesFixture.archive(tiles, NEW));
        server.builds("[" + entry(NEW, "4.15.2") + "]");

        run(AREA);

        assertEquals(Status.FINISHED, state().status());
        assertEquals(tiles.size(), storedTiles());
        assertNull(stored(missing));
    }

    /** The same requests from anywhere in the rounded cell: they cannot tell where in it. */
    @Test
    void theRequestsTellOnlyTheRoundedArea() {
        offer(NEW);
        run(MapArea.around(51.7501, 10.7501));
        List<String> first = server.rangesAsked();
        clear();
        server.requests.clear();

        run(MapArea.around(51.8499, 10.8499));

        assertFalse(first.isEmpty());
        assertEquals(first, server.rangesAsked());
        assertTrue(server.requests.stream().allMatch(request -> request.path().equals("/builds.json")
                || request.path().equals("/" + NEW)));
    }

    @Test
    void theSameBuildOfTheSameAreaIsNotLoadedAgain() throws IOException {
        offer(NEW);
        run(AREA);
        Instant loadedAt = state().loadedAt();
        Instant startedAt = state().startedAt();
        server.requests.clear();

        run(AREA);

        assertEquals(List.of(new FakeMapServer.Request("/builds.json", null)), server.requests);
        assertHolds(AREA, NEW);
        assertEquals(loadedAt, state().loadedAt());
        assertTrue(state().startedAt().isAfter(startedAt));
        assertEquals(Status.FINISHED, state().status());
    }

    @Test
    void aNewerBuildAndAnotherAreaReplaceTheMap() throws IOException {
        offer(OLD);
        run(AREA);
        offer(NEW);

        run(AREA);
        assertHolds(AREA, NEW);

        run(OTHER);
        assertHolds(OTHER, NEW);
    }

    static Stream<Arguments> failures() {
        return Stream.of(
                failure("no list of builds", LoadException.INVALID, server -> server.builds("<html>")),
                failure("no build", LoadException.INVALID, server -> server.builds("[]")),
                failure("build gone", LoadException.DOWNLOAD_FAILED,
                        server -> server.builds("[" + entry("20261209.pmtiles", "4.15.2") + "]")),
                failure("server error", LoadException.DOWNLOAD_FAILED, server -> server.ranges(
                        (exchange, file, from, to) -> exchange.sendResponseHeaders(503, -1))),
                failure("whole file instead of a range", LoadException.DOWNLOAD_FAILED, server -> server.ranges(
                        (exchange, file, from, to) -> FakeMapServer.endless(exchange))),
                failure("another range", LoadException.DOWNLOAD_FAILED, later((exchange, file, from, to) -> {
                    FakeMapServer.answer(exchange, "0-" + (to - from - 1) + "/" + file.length, "\"one\"", to - from);
                    exchange.getResponseBody().write(file, 0, to - from);
                })),
                failure("connection cut", LoadException.DOWNLOAD_FAILED, later((exchange, file, from, to) -> {
                    FakeMapServer.answer(exchange, from + "-" + (to - 1) + "/" + file.length, "\"one\"", to - from);
                    exchange.getResponseBody().write(file, from, (to - from) / 2);
                    exchange.getResponseBody().flush();
                })),
                failure("fewer bytes than announced", LoadException.DOWNLOAD_FAILED,
                        later((exchange, file, from, to) -> {
                            FakeMapServer.answer(exchange, from + "-" + (to - 1) + "/" + file.length, "\"one\"",
                                    (to - from) / 2);
                            exchange.getResponseBody().write(file, from, (to - from) / 2);
                        })),
                failure("more bytes than asked for", LoadException.DOWNLOAD_FAILED,
                        later((exchange, file, from, to) -> {
                            FakeMapServer.answer(exchange, from + "-" + (to - 1) + "/" + file.length, "\"one\"",
                                    to - from + 1);
                            exchange.getResponseBody().write(file, from, to - from);
                            exchange.getResponseBody().write(0);
                        })),
                failure("file replaced meanwhile", LoadException.DOWNLOAD_FAILED,
                        later((exchange, file, from, to) -> {
                            FakeMapServer.answer(exchange, from + "-" + (to - 1) + "/" + file.length, "\"two\"",
                                    to - from);
                            exchange.getResponseBody().write(file, from, to - from);
                        })),
                failure("not an archive", LoadException.INVALID, server -> server.file(NEW, new byte[20_000])),
                failure("nothing of the area", LoadException.INVALID, server -> server.file(NEW,
                        PmtilesFixture.archive(List.of(new Tile(15, 0, 0)), NEW))),
                failure("a tile not packed", LoadException.INVALID, server -> server.file(NEW,
                        oneTile("no gzip".getBytes(StandardCharsets.UTF_8)))),
                failure("a tile that unpacks to 32 MB", LoadException.INVALID, server -> server.file(NEW,
                        oneTile(PmtilesFixture.gzip(new byte[32 << 20])))));
    }

    private static Arguments failure(String name, String code, Consumer<FakeMapServer> breaks) {
        return Arguments.of(name, code, breaks);
    }

    /** The start of the file is answered, what comes after goes wrong. */
    private static Consumer<FakeMapServer> later(FakeMapServer.Ranges ranges) {
        return server -> server.ranges((exchange, file, from, to) -> {
            if (from == 0) {
                FakeMapServer.answer(exchange, file, from, to);
            } else {
                ranges.answer(exchange, file, from, to);
            }
        });
    }

    /** The last of the area's tiles is broken, all others are sound. */
    private static byte[] oneTile(byte[] content) {
        TreeMap<Long, byte[]> contents = new TreeMap<>();
        tiles(AREA).forEach(tile -> contents.put(tile.id(), PmtilesFixture.gzip(new byte[1])));
        contents.put(contents.lastKey(), content);
        return PmtilesFixture.archive(contents);
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("failures")
    void aFailureKeepsTheOldMap(String name, String code, Consumer<FakeMapServer> breaks) throws IOException {
        offer(OLD);
        run(AREA);
        List<Path> before = downloads();
        offer(NEW);
        breaks.accept(server);
        logs.clear();

        run(AREA);

        assertEquals(Status.FAILED, state().status());
        assertEquals(code, state().error());
        assertNotNull(state().endedAt());
        assertHolds(AREA, OLD);
        assertEquals(before, downloads());
        String logged = logs.describe();
        assertTrue(logged.contains("map failed: " + code), logged);
        assertFalse(logged.contains(AREA.key()) || logged.contains("127.0.0.1") || logged.contains("bytes"), logged);

        // and the next run mends it
        server.ranges(FakeMapServer::answer);
        offer(NEW);
        run(AREA);
        assertEquals(Status.FINISHED, state().status());
        assertHolds(AREA, NEW);
    }

    static Stream<Arguments> limits() {
        return Stream.of(
                Arguments.of("bytes", LoadException.TOO_LARGE,
                        new Limits(100_000, 150_000, 0, Duration.ofSeconds(20))),
                Arguments.of("tiles", LoadException.TOO_LARGE, new Limits(50 << 20, 5_000, 0, Duration.ofSeconds(20))),
                Arguments.of("disk", LoadException.INSUFFICIENT_SPACE,
                        new Limits(50 << 20, 150_000, Long.MAX_VALUE, Duration.ofSeconds(20))),
                Arguments.of("time", LoadException.DOWNLOAD_FAILED,
                        new Limits(50 << 20, 150_000, 0, Duration.ofMillis(300))));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("limits")
    void aLimitKeepsTheOldMap(String name, String code, Limits limits) throws IOException {
        offer(OLD);
        run(AREA);
        offer(NEW);
        server.requests.clear();
        if (name.equals("time")) {
            server.hold();
        }
        loader.close();
        loader = loader(limits);

        run(AREA);

        assertEquals(code, state().error());
        assertHolds(AREA, OLD);
        long asked = server.rangesAsked().stream().map(range -> range.substring("bytes=".length()).split("-"))
                .mapToLong(range -> Long.parseLong(range[1]) - Long.parseLong(range[0]) + 1).sum();
        assertTrue(asked < 100_000, "asked for tiles: " + server.rangesAsked());
    }

    @Test
    void onlyOneRunAtATime() throws IOException {
        offer(NEW);
        server.hold();

        assertTrue(loader.start(AREA));
        assertFalse(loader.start(OTHER));
        await(() -> !server.requests.isEmpty());
        assertEquals(Status.RUNNING, state().status());
        assertNull(state().endedAt());

        server.release();
        await(() -> !loader.loading());
        assertHolds(AREA, NEW);
    }

    @Test
    void aRestartWhileLoadingCountsAsFailedAndKeepsTheOldMap() throws IOException {
        offer(OLD);
        run(AREA);
        List<Path> before = downloads();
        offer(NEW);
        server.hold();
        server.requests.clear();
        assertTrue(loader.start(AREA));
        await(() -> !server.requests.isEmpty());

        loader.close();
        AreaLoader stopped = loader;
        await(() -> !stopped.loading());
        server.release();
        loader = loader(LIMITS);

        assertEquals(Status.FAILED, state().status());
        assertEquals(LoadException.INTERRUPTED, state().error());
        assertHolds(AREA, OLD);
        assertEquals(before, downloads());

        run(AREA);
        assertEquals(Status.FINISHED, state().status());
        assertHolds(AREA, NEW);
    }
}
