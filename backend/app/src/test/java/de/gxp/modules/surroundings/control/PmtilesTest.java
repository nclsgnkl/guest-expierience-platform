package de.gxp.modules.surroundings.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import java.util.stream.Stream;
import java.util.zip.CRC32;
import java.util.zip.GZIPInputStream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import de.gxp.modules.surroundings.control.PmtilesFixture.Entry;

class PmtilesTest {

    private static final Tile WORLD = new Tile(0, 0, 0);
    private static final byte[] CONTENT = PmtilesFixture.gzip(new byte[10]);

    private final List<ByteRange> read = new ArrayList<>();

    private List<Pmtiles.Found> find(byte[] file, List<Tile> tiles) throws LoadException, InterruptedException {
        return new Pmtiles(new Pmtiles.Source() {
            @Override
            public byte[] read(ByteRange range) {
                read.add(range);
                return Arrays.copyOfRange(file, (int) range.offset(), (int) Math.min(range.end(), file.length));
            }

            @Override
            public long size() {
                return file.length;
            }
        }).find(tiles);
    }

    private static String content(byte[] file, ByteRange bytes) throws IOException {
        try (GZIPInputStream in = new GZIPInputStream(
                new ByteArrayInputStream(file, (int) bytes.offset(), (int) bytes.length()))) {
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    @Test
    void numbersTilesAsTheFormatDoes() {
        assertEquals(List.of(0L, 1L, 2L, 3L, 4L, 5L, 19078479L),
                Stream.of(WORLD, new Tile(1, 0, 0), new Tile(1, 0, 1), new Tile(1, 1, 1), new Tile(1, 1, 0),
                        new Tile(2, 0, 0), new Tile(12, 3423, 1763)).map(Tile::id).toList());
    }

    /**
     * Written by {@code pmtiles convert}: all tiles up to zoom 7 and one of zoom 15,
     * in one directory below the root. A tile holds the number its name hashes to.
     */
    @Test
    void readsAnArchiveOfTheReferenceTool() throws Exception {
        byte[] file;
        try (InputStream in = getClass().getResourceAsStream("/surroundings/synthetic.pmtiles")) {
            file = in.readAllBytes();
        }
        List<Tile> there = new ArrayList<>(List.of(new Tile(15, 17371, 10872)));
        for (int z = 0; z <= 7; z++) {
            for (int x = 0; x < 1 << z; x++) {
                for (int y = 0; y < 1 << z; y++) {
                    there.add(new Tile(z, x, y));
                }
            }
        }
        List<Tile> asked = new ArrayList<>(there);
        asked.add(new Tile(15, 17371, 10873));
        asked.add(new Tile(8, 0, 0));

        List<Pmtiles.Found> found = find(file, asked);

        assertEquals(there.size(), found.size());
        assertTrue(found.stream().map(Pmtiles.Found::tile).toList().containsAll(there));
        for (Pmtiles.Found one : found) {
            CRC32 hash = new CRC32();
            hash.update((one.tile().z() + "/" + one.tile().x() + "/" + one.tile().y()).getBytes(
                    StandardCharsets.UTF_8));
            assertEquals("tile " + hash.getValue() % 64, content(file, one.bytes()), one.tile().toString());
        }
    }

    @Test
    void oneEntryStandsForSeveralEqualTiles() throws Exception {
        byte[] file = PmtilesFixture.file(PmtilesFixture.directory(List.of(
                new Entry(0, 1, CONTENT.length, 0), new Entry(1, 3, CONTENT.length, CONTENT.length))),
                new byte[0], new byte[2 * CONTENT.length]);

        Map<Tile, Long> offsets = find(file, List.of(WORLD, new Tile(1, 0, 1), new Tile(1, 1, 1), new Tile(1, 1, 0)))
                .stream().collect(Collectors.toMap(Pmtiles.Found::tile, found -> found.bytes().offset()));

        long data = file.length - 2L * CONTENT.length;
        assertEquals(Map.of(WORLD, data, new Tile(1, 0, 1), data + CONTENT.length,
                new Tile(1, 1, 1), data + CONTENT.length), offsets);
    }

    @Test
    void readsOnlyTheDirectoriesItNeeds() throws Exception {
        TreeMap<Long, byte[]> contents = new TreeMap<>();
        IntStream.range(0, 20_000).forEach(id -> contents.put((long) id, CONTENT));
        byte[] file = PmtilesFixture.archive(contents);

        assertEquals(1, find(file, List.of(new Tile(5, 3, 3))).size());

        assertEquals(2, read.size());
        assertTrue(read.get(1).length() < 10_000, "read " + read.get(1).length());
    }

    static Stream<Arguments> broken() {
        int length = CONTENT.length;
        byte[] sound = PmtilesFixture.archive(new TreeMap<>(Map.of(0L, CONTENT)));
        byte[] otherFormat = sound.clone();
        otherFormat[7] = 4;
        byte[] shallow = sound.clone();
        shallow[101] = 14;
        byte[] pictures = sound.clone();
        pictures[99] = 2;
        byte[] rootOutside = sound.clone();
        ByteBuffer.wrap(rootOutside).order(ByteOrder.LITTLE_ENDIAN).putLong(16, Long.MAX_VALUE);
        byte[] notPacked = sound.clone();
        notPacked[127] = 0;
        byte[] itself = PmtilesFixture.directory(List.of(new Entry(0, 0, 40, 0)));
        List<Entry> many = IntStream.range(0, 1_500).mapToObj(id -> new Entry(id, 0, 40, 0)).toList();
        return Stream.of(
                Arguments.of("empty", new byte[0]),
                Arguments.of("a web page", "<html>".repeat(100).getBytes(StandardCharsets.UTF_8)),
                Arguments.of("another version", otherFormat),
                Arguments.of("without the detailed zoom", shallow),
                Arguments.of("pictures", pictures),
                Arguments.of("root outside", rootOutside),
                Arguments.of("root not packed", notPacked),
                Arguments.of("root of zeros, 1000 times its size",
                        PmtilesFixture.file(PmtilesFixture.gzip(new byte[8 << 20]), new byte[0], CONTENT)),
                Arguments.of("more entries than bytes",
                        PmtilesFixture.file(PmtilesFixture.gzip(new byte[] { -1, -1, -1, 127, 0, 0 }), new byte[0],
                                CONTENT)),
                Arguments.of("tile outside", root(new Entry(0, 1, length, 1))),
                Arguments.of("tile far outside", root(new Entry(0, 1, length, Long.MAX_VALUE - 2))),
                Arguments.of("tile without bytes", root(new Entry(0, 1, 0, 0))),
                Arguments.of("twice the same tile", root(new Entry(0, 1, length, 0), new Entry(0, 1, length, 0))),
                Arguments.of("directory outside", root(new Entry(0, 0, length, 0))),
                Arguments.of("directory in itself", PmtilesFixture.file(itself, Arrays.copyOf(itself, 40), CONTENT)),
                Arguments.of("too many directories",
                        PmtilesFixture.file(PmtilesFixture.directory(many), new byte[40], CONTENT)));
    }

    private static byte[] root(Entry... entries) {
        return PmtilesFixture.file(PmtilesFixture.directory(List.of(entries)), new byte[0], CONTENT);
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("broken")
    void refusesABrokenArchive(String name, byte[] file) {
        List<Tile> tiles = new ArrayList<>();
        for (int z = 0; z <= 6; z++) {
            for (int x = 0; x < 1 << z; x++) {
                for (int y = 0; y < 1 << z; y++) {
                    tiles.add(new Tile(z, x, y));
                }
            }
        }
        LoadException refused = assertTimeoutPreemptively(Duration.ofSeconds(10),
                () -> assertThrows(LoadException.class, () -> find(file, tiles)));
        assertEquals(LoadException.INVALID, refused.code);
    }
}
