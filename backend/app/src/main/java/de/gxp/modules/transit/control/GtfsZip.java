package de.gxp.modules.transit.control;

import java.io.Closeable;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Path;
import java.util.Optional;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * A feed archive. Only tables asked for by name are read, streamed and never
 * unpacked; what comes out of the archive is counted, whatever it claims to be.
 */
final class GtfsZip implements Closeable {

    /** Bounds on what a feed, and the configured stops within it, may hold. */
    record Limits(long stopTimesBytes, long tableBytes, int lineLength, int stops, int trips, int stopTimes) {

        static final Limits DEFAULT = new Limits(4L << 30, 500L << 20, 8 * 1024, 200, 48_000, 1_200_000);
    }

    private final ZipFile zip;
    private final Limits limits;

    GtfsZip(Path file, Limits limits) throws IOException {
        this.zip = new ZipFile(file.toFile());
        this.limits = limits;
    }

    Limits limits() {
        return limits;
    }

    boolean has(String name) {
        return zip.getEntry(name) != null;
    }

    Csv table(String name) throws IOException {
        Optional<Csv> table = optionalTable(name);
        if (table.isEmpty()) {
            throw new GtfsException("missing table " + name);
        }
        return table.get();
    }

    Optional<Csv> optionalTable(String name) throws IOException {
        ZipEntry entry = zip.getEntry(name);
        if (entry == null) {
            return Optional.empty();
        }
        long max = "stop_times.txt".equals(name) ? limits.stopTimesBytes() : limits.tableBytes();
        return Optional.of(new Csv(new Bounded(zip.getInputStream(entry), max), limits.lineLength()));
    }

    @Override
    public void close() throws IOException {
        zip.close();
    }

    private static final class Bounded extends FilterInputStream {

        private long remaining;

        Bounded(InputStream in, long max) {
            super(in);
            this.remaining = max;
        }

        @Override
        public int read() throws IOException {
            int b = super.read();
            if (b >= 0) {
                count(1);
            }
            return b;
        }

        @Override
        public int read(byte[] bytes, int offset, int length) throws IOException {
            int count = super.read(bytes, offset, length);
            if (count > 0) {
                count(count);
            }
            return count;
        }

        private void count(int bytes) throws GtfsException {
            remaining -= bytes;
            if (remaining < 0) {
                throw new GtfsException("table too large");
            }
        }
    }
}
