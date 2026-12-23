package de.gxp.modules.transit.control;

import java.io.IOException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.Optional;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.BooleanSupplier;
import java.util.function.Supplier;

import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;

import de.gxp.api.model.TransitStopDto;
import jakarta.annotation.PreDestroy;
import jakarta.enterprise.context.ApplicationScoped;

/**
 * Loads the feed in the background, one run at a time: download to a temporary
 * file, filter to the configured stop, switch over. A failed run leaves what is
 * stored. Logs name neither the address nor the answer.
 */
@ApplicationScoped
class TimetableLoader {

    private static final Logger LOG = Logger.getLogger(TimetableLoader.class);

    private static final String DEFAULT_URL = "https://download.gtfs.de/germany/nv_free/latest.zip";
    private static final Duration RETRY_AFTER = Duration.ofHours(1);
    private static final String TEMP_PREFIX = "gxp-gtfs-";
    /** Older than any download may take: left behind by a run that was killed. */
    private static final Duration ORPHANED_AFTER = Duration.ofHours(2);
    private static final String[] NEEDED = { "agency.txt", "stops.txt", "routes.txt", "trips.txt", "stop_times.txt" };

    private final TimetableStore store;
    private final String url;
    private final FeedDownload download;
    private final ExecutorService executor;
    private boolean running;
    private boolean again;
    private volatile Instant failedAt;

    TimetableLoader(TimetableStore store,
            @ConfigProperty(name = "gxp.transit.static-url") Optional<String> url,
            @ConfigProperty(name = "quarkus.application.version") String version) {
        this.store = store;
        this.url = url.map(String::strip).orElse(DEFAULT_URL);
        this.download = new FeedDownload("gxp-backend/" + version, FeedDownload.Limits.DEFAULT);
        ClassLoader loader = TimetableLoader.class.getClassLoader();
        this.executor = Executors.newSingleThreadExecutor(task -> {
            Thread thread = new Thread(task, "transit-timetable");
            thread.setDaemon(true);
            thread.setContextClassLoader(loader);
            return thread;
        });
    }

    @PreDestroy
    void close() {
        executor.shutdownNow();
        download.close();
    }

    synchronized boolean loading() {
        return running;
    }

    /** Whether to hold back a run nobody asked for. */
    boolean recentlyFailed() {
        Instant failed = failedAt;
        Instant now = Instant.now();
        // a failure later than now means the clock went back
        return failed != null && !now.isBefore(failed) && now.isBefore(failed.plus(RETRY_AFTER));
    }

    void forgetFailure() {
        failedAt = null;
    }

    /**
     * Starts a run, unless one is going on.
     *
     * @param stop   reads the configured stop, {@code null} when there is none
     * @param repeat the stop may have changed: run once more after a current run
     */
    synchronized void request(Supplier<TransitStopDto> stop, boolean repeat) {
        if (running) {
            again |= repeat;
            return;
        }
        running = true;
        executor.execute(() -> drain(stop));
    }

    /**
     * The stored stop was written. A current run may have read the one before,
     * so another follows it; without a run, one starts if {@code behind} says so.
     * That is asked while no run can switch over.
     */
    synchronized void stopChanged(Supplier<TransitStopDto> stop, BooleanSupplier behind) {
        if (running || behind.getAsBoolean()) {
            request(stop, true);
        }
    }

    private void drain(Supplier<TransitStopDto> stop) {
        boolean more = true;
        try {
            while (more) {
                run(stop);
                synchronized (this) {
                    more = again;
                    again = false;
                    running = more;
                }
            }
        } finally {
            if (more) {
                synchronized (this) {
                    running = false;
                }
            }
        }
    }

    private void run(Supplier<TransitStopDto> configured) {
        try {
            load(configured.get());
            failedAt = null;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (FeedException e) {
            fail(e.code, e.getMessage());
        } catch (GtfsException e) {
            fail("feed-invalid", e.getMessage());
        } catch (IOException e) {
            fail("feed-invalid", e.getClass().getSimpleName());
        } catch (RuntimeException | Error e) {
            // an Error too, above all out of memory: without a failure it would be tried again at once
            // the class only: a message may quote the feed or the stored content
            fail("import-failed", e.getClass().getSimpleName());
        }
    }

    private void load(TransitStopDto stop) throws IOException, InterruptedException, FeedException {
        if (stop == null) {
            store.removeTimetable();
        }
        TimetableStore.State state = store.state();
        // ask for a newer build only when the loaded one has already served this stop
        boolean conditional = state.indexBuiltAt() != null
                && (stop == null || TimetableStore.key(stop).equals(state.appliedStop()));
        removeOrphans();
        Path archive = Files.createTempFile(TEMP_PREFIX, ".zip");
        try {
            FeedDownload.Answer answer = download.fetch(url, archive,
                    conditional ? state.etag() : null, conditional ? state.lastModified() : null);
            if (answer.unchanged()) {
                store.checked();
                return;
            }
            GtfsZip.Limits limits = GtfsZip.Limits.DEFAULT;
            requireTables(archive, limits);
            Instant builtAt = builtAt(answer.lastModified());
            Optional<StopTimetable> timetable = stop == null ? Optional.empty()
                    : TimetableImport.read(archive, stop.getName(), stop.getLat(), stop.getLon(), builtAt, limits);
            store.switchOver(archive, limits, builtAt, answer.etag(), answer.lastModified(), stop, timetable);
            if (stop != null && timetable.isEmpty()) {
                LOG.warn("Timetable loaded, but it does not know the configured stop");
            } else {
                LOG.info("Timetable loaded");
            }
        } finally {
            Files.deleteIfExists(archive);
        }
    }

    private void fail(String code, String reason) {
        failedAt = Instant.now();
        LOG.warnf("Timetable load failed: %s (%s)", code, reason);
        try {
            store.failed(code);
        } catch (RuntimeException | Error e) {
            LOG.warnf("Timetable state not stored: %s", e.getClass().getSimpleName());
        }
    }

    /** A build that lacks a table must not replace anything. */
    private static void requireTables(Path archive, GtfsZip.Limits limits) throws IOException {
        try (GtfsZip zip = new GtfsZip(archive, limits)) {
            for (String table : NEEDED) {
                if (!zip.has(table)) {
                    throw new GtfsException("missing table " + table);
                }
            }
            if (!zip.has("calendar.txt") && !zip.has("calendar_dates.txt")) {
                throw new GtfsException("no calendar");
            }
        }
    }

    /** When the build was made, as the source says; else now. */
    static Instant builtAt(String lastModified) {
        Instant now = Instant.now();
        if (lastModified == null) {
            return now;
        }
        try {
            Instant built = ZonedDateTime.parse(lastModified, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant();
            return built.isBefore(now) ? built : now;
        } catch (DateTimeParseException e) {
            return now;
        }
    }

    private static void removeOrphans() {
        Path directory = Path.of(System.getProperty("java.io.tmpdir"));
        Instant limit = Instant.now().minus(ORPHANED_AFTER);
        try (DirectoryStream<Path> files = Files.newDirectoryStream(directory, TEMP_PREFIX + "*.zip")) {
            for (Path file : files) {
                if (Files.getLastModifiedTime(file).toInstant().isBefore(limit)) {
                    Files.deleteIfExists(file);
                }
            }
        } catch (IOException e) {
            LOG.warnf("Old downloads not removed: %s", e.getClass().getSimpleName());
        }
    }
}
