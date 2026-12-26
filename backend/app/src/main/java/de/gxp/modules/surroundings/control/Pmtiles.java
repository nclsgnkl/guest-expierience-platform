package de.gxp.modules.surroundings.control;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.zip.GZIPInputStream;

/**
 * Finds tiles in a PMTiles archive (version 3) without loading it:
 * <a href="https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md">the format</a>.
 * Nothing in it is trusted.
 */
final class Pmtiles {

    interface Source {

        /** The bytes, fewer at the end of the file. */
        byte[] read(ByteRange range) throws LoadException, InterruptedException;

        /** Of the file; known after the first read. */
        long size();
    }

    /** @param bytes where in the file */
    record Found(Tile tile, ByteRange bytes) {
    }

    /** Holds the header and the root directory. */
    private static final int START = 16_384;
    private static final int HEADER = 127;
    private static final byte[] MAGIC = "PMTiles\3".getBytes(StandardCharsets.ISO_8859_1);
    private static final int GZIP = 2;
    private static final int VECTOR_TILES = 1;

    /** Below the root; the format discourages more than one. */
    private static final int MAX_LEVELS = 3;
    /** Packed, of one directory; the public build has up to 170 KB. */
    private static final int MAX_DIRECTORY = 1 << 20;
    private static final int MAX_UNPACKED = 4 << 20;
    /** Per level. */
    private static final int MAX_DIRECTORIES = 1_000;
    private static final long MAX_DIRECTORIES_BYTES = 64L << 20;
    /** Packed; those of the public build stay below 1 MB. */
    private static final int MAX_TILE = 4 << 20;

    /** What to read more than needed for fewer requests. */
    static final double SPARE = 0.05;

    private final Source source;

    Pmtiles(Source source) {
        this.source = source;
    }

    private record Wanted(long id, Tile tile) {
    }

    /** A directory yet to be read, and the first tile after it. */
    private record Leaf(ByteRange bytes, long from, long to) {
    }

    private record Header(ByteRange root, ByteRange leaves, ByteRange data) {
    }

    /** Those of the tiles that the archive has; it leaves out empty ones. */
    List<Found> find(List<Tile> tiles) throws LoadException, InterruptedException {
        List<Wanted> wanted = tiles.stream().map(tile -> new Wanted(tile.id(), tile))
                .sorted(Comparator.comparingLong(Wanted::id)).toList();
        long[] ids = wanted.stream().mapToLong(Wanted::id).toArray();
        List<Found> found = new ArrayList<>();

        byte[] start = source.read(new ByteRange(0, START));
        Header header = header(start);
        List<Leaf> leaves = new ArrayList<>();
        scan(Arrays.copyOfRange(start, (int) header.root().offset(), (int) header.root().end()),
                new Leaf(header.root(), 0, Long.MAX_VALUE), header, wanted, ids, found, leaves);
        for (int level = 0; !leaves.isEmpty(); level++) {
            if (level == MAX_LEVELS || leaves.size() > MAX_DIRECTORIES
                    || leaves.stream().mapToLong(leaf -> leaf.bytes().length()).sum() > MAX_DIRECTORIES_BYTES) {
                throw LoadException.invalid("too many directories");
            }
            List<Leaf> next = new ArrayList<>();
            for (ByteRange range : ByteRange.join(leaves.stream().map(Leaf::bytes).toList(), SPARE)) {
                byte[] bytes = source.read(range);
                for (Leaf leaf : leaves) {
                    int at = (int) (leaf.bytes().offset() - range.offset());
                    if (at >= 0 && leaf.bytes().end() <= range.end()) {
                        scan(Arrays.copyOfRange(bytes, at, at + (int) leaf.bytes().length()), leaf, header, wanted,
                                ids, found, next);
                    }
                }
            }
            leaves = next;
        }
        return found;
    }

    private Header header(byte[] start) throws LoadException {
        if (start.length < HEADER || !Arrays.equals(start, 0, MAGIC.length, MAGIC, 0, MAGIC.length)) {
            throw LoadException.invalid("not a PMTiles archive");
        }
        ByteBuffer header = ByteBuffer.wrap(start).order(ByteOrder.LITTLE_ENDIAN);
        ByteRange root = new ByteRange(header.getLong(8), header.getLong(16));
        ByteRange leaves = new ByteRange(header.getLong(40), header.getLong(48));
        ByteRange data = new ByteRange(header.getLong(56), header.getLong(64));
        requireWithin(root, new ByteRange(0, start.length));
        requireWithin(leaves, new ByteRange(0, source.size()));
        requireWithin(data, new ByteRange(0, source.size()));
        if (header.get(97) != GZIP || header.get(98) != GZIP || header.get(99) != VECTOR_TILES) {
            throw LoadException.invalid("not packed vector tiles");
        }
        if (header.get(100) != 0 || header.get(101) < MapArea.MAX_ZOOM) {
            throw LoadException.invalid("lacks zooms");
        }
        return new Header(root, leaves, data);
    }

    private static void requireWithin(ByteRange range, ByteRange outer) throws LoadException {
        // no sum of two untrusted numbers: it may overflow
        if (range.offset() < 0 || range.length() < 0 || range.offset() > outer.length()
                || range.length() > outer.length() - range.offset()) {
            throw LoadException.invalid("points outside of the file");
        }
    }

    /** Adds the wanted tiles of the directory and the directories below that may have more. */
    private static void scan(byte[] packed, Leaf self, Header header, List<Wanted> wanted, long[] ids,
            List<Found> found, List<Leaf> leaves) throws LoadException {
        Directory directory = Directory.read(packed);
        for (int i = 0; i < directory.ids.length; i++) {
            long from = directory.ids[i];
            if (from < self.from() || from >= self.to()) {
                throw LoadException.invalid("directory out of order");
            }
            long run = directory.runs[i];
            long next = i + 1 < directory.ids.length ? directory.ids[i + 1] : self.to();
            long to = run == 0 ? next : from + Math.min(run, next - from);
            int first = firstFrom(ids, from);
            if (first == ids.length || ids[first] >= to) {
                continue;
            }
            ByteRange section = run == 0 ? header.leaves() : header.data();
            ByteRange bytes = new ByteRange(directory.offsets[i], directory.lengths[i]);
            requireWithin(bytes, section);
            if (bytes.length() == 0 || bytes.length() > (run == 0 ? MAX_DIRECTORY : MAX_TILE)) {
                throw LoadException.invalid("an entry of impossible size");
            }
            ByteRange inFile = new ByteRange(section.offset() + bytes.offset(), bytes.length());
            if (run == 0) {
                leaves.add(new Leaf(inFile, from, to));
            } else {
                for (int at = first; at < ids.length && ids[at] < to; at++) {
                    found.add(new Found(wanted.get(at).tile(), inFile));
                }
            }
        }
    }

    private static int firstFrom(long[] ids, long id) {
        int at = Arrays.binarySearch(ids, id);
        return at < 0 ? -at - 1 : at;
    }

    /** The entries of one directory. A run of 0 stands for a directory, else it is the number of equal tiles. */
    private record Directory(long[] ids, long[] runs, long[] lengths, long[] offsets) {

        static Directory read(byte[] packed) throws LoadException {
            ByteBuffer in = ByteBuffer.wrap(unpack(packed));
            long count = number(in);
            // each entry takes four bytes or more
            if (count == 0 || count > in.remaining() / 4) {
                throw LoadException.invalid("broken directory");
            }
            long[][] columns = new long[4][(int) count];
            for (long[] column : columns) {
                for (int i = 0; i < column.length; i++) {
                    column[i] = number(in);
                }
            }
            long[] ids = columns[0];
            long[] lengths = columns[2];
            long[] offsets = columns[3];
            for (int i = 1; i < ids.length; i++) {
                long id = ids[i - 1] + ids[i];
                if (id <= ids[i - 1]) {
                    throw LoadException.invalid("directory out of order");
                }
                ids[i] = id;
            }
            for (int i = 0; i < offsets.length; i++) {
                if (offsets[i] == 0 && i == 0) {
                    throw LoadException.invalid("broken directory");
                }
                // 0: right behind the one before. An overflow turns negative and is refused with the entry
                offsets[i] = offsets[i] == 0 ? offsets[i - 1] + lengths[i - 1] : offsets[i] - 1;
            }
            return new Directory(ids, columns[1], lengths, offsets);
        }

        private static byte[] unpack(byte[] packed) throws LoadException {
            try (GZIPInputStream in = new GZIPInputStream(new ByteArrayInputStream(packed))) {
                byte[] unpacked = in.readNBytes(MAX_UNPACKED + 1);
                if (unpacked.length > MAX_UNPACKED) {
                    throw LoadException.invalid("directory too large");
                }
                return unpacked;
            } catch (IOException e) {
                throw LoadException.invalid("broken directory");
            }
        }

        /** A varint, below 2^63. */
        private static long number(ByteBuffer in) throws LoadException {
            long value = 0;
            for (int shift = 0; shift < 63 && in.hasRemaining(); shift += 7) {
                byte next = in.get();
                value |= (long) (next & 0x7f) << shift;
                if (next >= 0) {
                    return value;
                }
            }
            throw LoadException.invalid("broken directory");
        }
    }
}
