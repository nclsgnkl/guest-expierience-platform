package de.gxp.modules.transit.control;

import java.io.Closeable;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.channels.OverlappingFileLockException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;

import org.jboss.logging.Logger;

/**
 * A downloaded feed on disk, some 300 MB that must not outlive the process, even a
 * killed one. Once the archive is open it has no name any more, and the system frees
 * the space. Until then it is locked: one without a lock is left behind.
 */
final class ArchiveFile implements Closeable {

    private static final Logger LOG = Logger.getLogger(ArchiveFile.class);
    private static final String PREFIX = "gxp-timetable-";
    private static final String SUFFIX = ".zip";

    private final Path path;
    private final FileChannel channel;

    private ArchiveFile(Path path, FileChannel channel) {
        this.path = path;
        this.channel = channel;
    }

    static ArchiveFile create(Path directory) throws IOException {
        while (true) {
            Path path = Files.createTempFile(directory, PREFIX, SUFFIX);
            FileChannel channel = FileChannel.open(path, StandardOpenOption.WRITE, StandardOpenOption.CREATE);
            // before the lock, an instance that starts may take it for left behind and remove it
            if (channel.tryLock() != null && Files.exists(path)) {
                return new ArchiveFile(path, channel);
            }
            channel.close();
        }
    }

    Path path() {
        return path;
    }

    /** At the end. The file stays open: closing it would give up the lock. */
    void write(byte[] bytes) throws IOException {
        ByteBuffer remaining = ByteBuffer.wrap(bytes);
        while (remaining.hasRemaining()) {
            channel.write(remaining);
        }
    }

    /** To be called once: the name is gone afterwards. */
    GtfsZip open(GtfsZip.Limits limits) throws IOException {
        GtfsZip zip = new GtfsZip(path, limits);
        Files.deleteIfExists(path);
        return zip;
    }

    @Override
    public void close() throws IOException {
        // the name first: without the lock it would count as left behind
        Files.deleteIfExists(path);
        channel.close();
    }

    /** Removes what killed processes left; what another instance is loading stays. */
    static void removeLeftBehind(Path directory) {
        try (DirectoryStream<Path> files = Files.newDirectoryStream(directory, PREFIX + "*" + SUFFIX)) {
            for (Path file : files) {
                removeUnlessLocked(file);
            }
        } catch (IOException e) {
            LOG.warnf("Old downloads not looked for: %s", e.getClass().getSimpleName());
        }
    }

    private static void removeUnlessLocked(Path file) {
        try (FileChannel channel = FileChannel.open(file, StandardOpenOption.WRITE)) {
            if (channel.tryLock() != null) {
                Files.deleteIfExists(file);
            }
        } catch (OverlappingFileLockException e) {
            // in use by this very process
        } catch (IOException e) {
            LOG.warnf("Old download not removed: %s", e.getClass().getSimpleName());
        }
    }
}
