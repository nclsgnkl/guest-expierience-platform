package de.gxp.modules.surroundings.control;

import java.io.ByteArrayInputStream;
import java.io.EOFException;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.file.Path;
import java.util.List;
import java.util.function.BiConsumer;
import java.util.zip.GZIPInputStream;

/**
 * Downloaded tiles, one after the other in a file.
 *
 * @param tiles and where each lies in the file; equal ones lie there once
 */
record TileFile(Path file, List<Pmtiles.Found> tiles) {

    /** Unpacked; a larger one would only bring the kiosk down. */
    private static final int MAX_UNPACKED = 16 << 20;

    /** Hands over each tile as it was packed, having seen that it can be unpacked. */
    void forEach(BiConsumer<Tile, byte[]> consumer) throws IOException {
        byte[] buffer = new byte[1 << 16];
        try (FileChannel in = FileChannel.open(file)) {
            for (Pmtiles.Found found : tiles) {
                ByteBuffer data = ByteBuffer.allocate((int) found.bytes().length());
                while (data.hasRemaining()) {
                    if (in.read(data, found.bytes().offset() + data.position()) < 0) {
                        throw new EOFException();
                    }
                }
                requireUnpackable(data.array(), buffer);
                consumer.accept(found.tile(), data.array());
            }
        }
    }

    private static void requireUnpackable(byte[] packed, byte[] buffer) throws IOException {
        int unpacked = 0;
        try (GZIPInputStream in = new GZIPInputStream(new ByteArrayInputStream(packed))) {
            for (int read; (read = in.read(buffer)) >= 0;) {
                unpacked += read;
                if (unpacked > MAX_UNPACKED) {
                    throw new IOException("tile too large");
                }
            }
        }
    }
}
