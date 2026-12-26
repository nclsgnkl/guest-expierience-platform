package de.gxp.modules.surroundings.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.channels.FileChannel;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.stream.LongStream;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;

import de.gxp.modules.surroundings.control.PbfFixture.Member;

class PlaceReaderTest {

    private static final MapArea AREA = MapArea.around(51.8, 10.8);

    @TempDir
    Path directory;

    private Map<String, Place> read(byte[] file, int max, Map<String, Place> known)
            throws IOException, LoadException, InterruptedException {
        Path path = Files.write(directory.resolve("extract"), file);
        Map<String, Place> places = new HashMap<>(known);
        try (FileChannel channel = FileChannel.open(path)) {
            PlaceReader.read(channel, AREA, max, places);
        }
        return places;
    }

    private Map<String, Place> read(byte[] file) throws IOException, LoadException, InterruptedException {
        return read(file, 1000, Map.of());
    }

    /** A place of each kind, and what must not become one. */
    private static PbfFixture region() {
        return new PbfFixture()
                .node(1, 51.81, 10.81, "amenity", "restaurant", "name", "Krone", "opening_hours", "Mo 10:00-12:00")
                .node(2, 51.82, 10.82, "amenity", "restaurant")
                .node(3, 51.83, 10.83, "highway", "bus_stop", "name", "Markt")
                .node(4, 53.0, 10.8, "amenity", "cafe", "name", "Zu weit weg")
                .node(10, 51.80, 10.80).node(11, 51.80, 10.82).node(12, 51.84, 10.82).node(13, 51.84, 10.80)
                .node(14, 51.81, 10.81).node(15, 53.1, 10.8)
                .way(1, List.of(10L, 11L, 12L, 13L, 10L), "tourism", "museum", "name", "Museum")
                .way(2, List.of(10L, 11L))
                .way(3, List.of(12L, 13L, 10L))
                .way(4, List.of(14L))
                .way(5, List.of(15L), "tourism", "museum", "name", "Zu weit weg")
                .way(6, List.of(99L), "tourism", "museum", "name", "Nirgends")
                .relation(1, List.of(new Member(1, 2, "outer"), new Member(1, 3, "outer"), new Member(1, 4, "inner")),
                        "type", "multipolygon", "historic", "castle", "name", "Schloss")
                .relation(2, List.of(new Member(0, 14, ""), new Member(1, 77, ""), new Member(2, 1, "")),
                        "type", "site", "site", "piste", "name", "Skigebiet")
                .relation(3, List.of(), "type", "site", "site", "piste", "name", "Leer");
    }

    @ParameterizedTest
    @ValueSource(booleans = { false, true })
    void aPlaceMayBeANodeAWayOrARelation(boolean plain) throws Exception {
        PbfFixture region = region();

        Map<String, Place> places = read((plain ? region.plain() : region).file());

        assertEquals(Set.of("node/1", "way/1", "relation/1", "relation/2"), places.keySet());
        Place krone = places.get("node/1");
        assertEquals("Krone", krone.name());
        assertEquals(PlaceCategory.RESTAURANTS, krone.category());
        assertEquals(List.of("10:00-12:00"), krone.hours().days().getFirst());
        assertAt(51.81, 10.81, krone);
        // the middle of the outline, wherever most of its points are
        assertAt(51.82, 10.81, places.get("way/1"));
        assertAt(51.82, 10.81, places.get("relation/1"));
        assertAt(51.81, 10.81, places.get("relation/2"));
    }

    private static void assertAt(double lat, double lon, Place place) {
        assertEquals(lat, place.lat(), 1e-6);
        assertEquals(lon, place.lon(), 1e-6);
    }

    @Test
    void aLongOutlineKeepsItsMiddle() throws Exception {
        PbfFixture file = new PbfFixture();
        long[] ids = LongStream.range(1, 5000).toArray();
        for (long id : ids) {
            double angle = 2 * Math.PI * id / ids.length;
            file.node(id, 51.8 + Math.sin(angle) / 100, 10.8 + Math.cos(angle) / 100);
        }
        file.way(1, Arrays.stream(ids).boxed().toList(), "water", "lake", "name", "See");

        Place lake = read(file.file()).get("way/1");

        assertEquals(51.8, lake.lat(), 1e-4);
        assertEquals(10.8, lake.lon(), 1e-4);
    }

    @Test
    void whatAnotherExtractHadIsThereOnce() throws Exception {
        Map<String, Place> first = read(region().file());

        Map<String, Place> both = read(region().node(100, 51.8, 10.8, "shop", "books", "name", "Buch").file(), 1000,
                first);

        assertEquals(first.size() + 1, both.size());
        assertTrue(both.keySet().containsAll(first.keySet()));
    }

    @Test
    void tooManyPlacesAreRefused() {
        LoadException refused = assertThrows(LoadException.class, () -> read(region().file(), 3, Map.of()));
        assertEquals(LoadException.TOO_LARGE, refused.code);
    }

    static Stream<Arguments> broken() {
        byte[] sound = region().file();
        byte[] header = PbfFixture.block("OSMHeader", new byte[0], true);
        return Stream.of(
                Arguments.of("no extract", "<html>not found</html>".repeat(1000).getBytes()),
                Arguments.of("cut off", Arrays.copyOf(sound, sound.length - 5)),
                Arguments.of("no header", PbfFixture.block("OSMData", new byte[0], true)),
                Arguments.of("a kind we cannot read", region().feature("HistoricalInformation").file()),
                Arguments.of("a block of 1 GB", join(header, PbfFixture.framed("OSMData", new byte[100], 1 << 30))),
                Arguments.of("a block of negative length", join(header, PbfFixture.framed("OSMData", new byte[0], -9))),
                Arguments.of("unpacks to 1 GB", data(header, PbfFixture.unpacksTo(1 << 30, new byte[100]))),
                Arguments.of("unpacks to more", data(header, PbfFixture.unpacksTo(100, new byte[10_000]))),
                Arguments.of("unpacks to less", data(header, PbfFixture.unpacksTo(10_000, new byte[100]))),
                Arguments.of("a text that is not there", join(header, PbfFixture.block("OSMData",
                        PbfFixture.message(out -> out.writeByteArray(2, PbfFixture.message(group -> group
                                .writeByteArray(4, PbfFixture.message(relation -> {
                                    relation.writeByteArray(2, new byte[] { 9 });
                                    relation.writeByteArray(3, new byte[] { 9 });
                                }))))), true))));
    }

    private static byte[] data(byte[] header, byte[] blob) {
        return join(header, PbfFixture.framed("OSMData", blob, blob.length));
    }

    private static byte[] join(byte[] one, byte[] other) {
        ByteArrayOutputStream both = new ByteArrayOutputStream();
        both.writeBytes(one);
        both.writeBytes(other);
        return both.toByteArray();
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("broken")
    void aBrokenFileIsRefused(String name, byte[] file) {
        LoadException refused = assertThrows(LoadException.class, () -> read(file));
        assertEquals(LoadException.INVALID, refused.code);
    }

    /** Whatever is in the file, it is read or refused, but nothing else happens. */
    @Test
    void aDamagedFileDoesNoHarm() throws Exception {
        byte[] sound = region().plain().file();
        Random random = new Random(7);
        int refused = 0;
        for (int i = 0; i < 5000; i++) {
            byte[] damaged = sound.clone();
            for (int hit = 0; hit < 3; hit++) {
                damaged[random.nextInt(damaged.length)] = (byte) random.nextInt();
            }
            try {
                read(damaged);
            } catch (LoadException e) {
                refused++;
            }
        }
        assertTrue(refused > 1000, "only " + refused);
    }
}
