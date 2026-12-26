package de.gxp.modules.surroundings.control;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.TreeMap;
import java.util.zip.GZIPOutputStream;

/** Writes PMTiles archives, sound ones and others. */
final class PmtilesFixture {

    /** @param run 0 for a directory */
    record Entry(long id, long run, long length, long offset) {
    }

    private static final int TILES_PER_DIRECTORY = 1_000;

    private PmtilesFixture() {
    }

    /** What the tile holds, unpacked. */
    static String text(Tile tile, String build) {
        return build + " " + tile.z() + "/" + tile.x() + "/" + tile.y();
    }

    /** An archive with directories below the root. Each tile says which it is. */
    static byte[] archive(Collection<Tile> tiles, String build) {
        TreeMap<Long, byte[]> contents = new TreeMap<>();
        tiles.forEach(tile -> contents.put(tile.id(), gzip(text(tile, build).getBytes(StandardCharsets.UTF_8))));
        return archive(contents);
    }

    static byte[] archive(TreeMap<Long, byte[]> contents) {
        ByteArrayOutputStream data = new ByteArrayOutputStream();
        ByteArrayOutputStream leaves = new ByteArrayOutputStream();
        List<Entry> root = new ArrayList<>();
        List<Entry> leaf = new ArrayList<>();
        contents.forEach((id, content) -> {
            leaf.add(new Entry(id, 1, content.length, data.size()));
            data.writeBytes(content);
            if (leaf.size() == TILES_PER_DIRECTORY || id.equals(contents.lastKey())) {
                byte[] packed = directory(leaf);
                root.add(new Entry(leaf.getFirst().id(), 0, packed.length, leaves.size()));
                leaves.writeBytes(packed);
                leaf.clear();
            }
        });
        return file(directory(root), leaves.toByteArray(), data.toByteArray());
    }

    static byte[] file(byte[] root, byte[] leaves, byte[] data) {
        ByteBuffer file = ByteBuffer.allocate(127 + root.length + leaves.length + data.length)
                .order(ByteOrder.LITTLE_ENDIAN);
        file.put("PMTiles\3".getBytes(StandardCharsets.ISO_8859_1));
        file.putLong(127).putLong(root.length);
        file.putLong(127).putLong(0);
        file.putLong(127 + root.length).putLong(leaves.length);
        file.putLong(127 + root.length + leaves.length).putLong(data.length);
        file.position(96);
        file.put(new byte[] { 1, 2, 2, 1, 0, 15 });
        file.position(127);
        return file.put(root).put(leaves).put(data).array();
    }

    static byte[] directory(List<Entry> entries) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        number(out, entries.size());
        long last = 0;
        for (Entry entry : entries) {
            number(out, entry.id() - last);
            last = entry.id();
        }
        entries.forEach(entry -> number(out, entry.run()));
        entries.forEach(entry -> number(out, entry.length()));
        entries.forEach(entry -> number(out, entry.offset() + 1));
        return gzip(out.toByteArray());
    }

    private static void number(ByteArrayOutputStream out, long value) {
        long rest = value;
        while ((rest & ~0x7fL) != 0) {
            out.write((int) (rest & 0x7f) | 0x80);
            rest >>>= 7;
        }
        out.write((int) rest);
    }

    static byte[] gzip(byte[] content) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (GZIPOutputStream gzip = new GZIPOutputStream(out)) {
            gzip.write(content);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return out.toByteArray();
    }
}
