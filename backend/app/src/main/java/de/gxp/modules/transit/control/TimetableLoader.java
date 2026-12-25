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
import java.util.List;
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
 * file, filter to the configured stops, switch over. A failed run leaves what is
 * stored. Logs name neither the address nor the answer.
 */
@ApplicationScoped
class TimetableLoader {

    private static final Logger LOG = Logger.getLogger(TimetableLoader.class);

    private static final String DEFAULT_URL = "https://download.gtfs.de/germany/nv_free/latest.zip";
    private static final Duration RETRY_AFTER = Duration.ofHours(1);
    private static final Duration MAX_RETRY_AFTER = Duration.ofDays(1);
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
    private volatile Failure failure;

    /** @param retryAfter how long to hold back what nobody asked for */
    private record Failure(Instant at, Duration retryAfter) {
    }

    TimetableLoader(TimetableStore store,
            @ConfigProperty(name = "gxp.transit.static-url") Optional<String> url,
            @ConfigProperty(name = "quarkus.application.version") String version) {
        this.store = store;
        this.url = url.map(String::strip).orElse(DEFAULT_URL);
        this.download = new FeedDownload("gxp-backend/" + version, FeedDownload.Limits.DEFAULT);
        this.executor = worker("transit-timetable");
    }

    /** A thread of the module's own. */
    static ExecutorService worker(String name) {
        ClassLoader loader = TimetableLoader.class.getClassLoader();
        return Executors.newSingleThreadExecutor(task -> {
            Thread thread = new Thread(task, name);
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
    boolean recentlyFailed(Instant now) {
        Failure last = failure;
        // a failure later than now means the clock went back
        return last != null && !now.isBefore(last.at()) && now.isBefore(last.at().plus(last.retryAfter()));
    }

    void forgetFailure() {
        failure = null;
    }

    /**
     * Starts a run, unless one is going on.
     *
     * @param stops  reads the configured stops
     * @param repeat the stops may have changed: run once more after a current run
     */
    synchronized void request(Supplier<List<TransitStopDto>> stops, boolean repeat) {
        if (running) {
            again |= repeat;
            return;
        }
        running = true;
        executor.execute(() -> drain(stops));
    }

    /**
     * The stored stops were written. A current run may have read those before,
     * so another follows it; without a run, one starts if {@code behind} says so.
     * That is asked while no run can switch over.
     */
    synchronized void stopsChanged(Supplier<List<TransitStopDto>> stops, BooleanSupplier behind) {
        forgetFailure();
        if (running || behind.getAsBoolean()) {
            request(stops, true);
        }
    }

    private void drain(Supplier<List<TransitStopDto>> stops) {
        boolean more = true;
        try {
            while (more) {
                run(stops);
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

    private void run(Supplier<List<TransitStopDto>> configured) {
        try {
            load(configured.get());
            forgetFailure();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (FeedException e) {
            fail(e.code, e.getMessage(), "feed-too-large".equals(e.code));
        } catch (GtfsException e) {
            fail("feed-invalid", e.getMessage(), true);
        } catch (IOException e) {
            fail("feed-invalid", e.getClass().getSimpleName(), true);
        } catch (RuntimeException | Error e) {
            // an Error too, above all out of memory: without a failure it would be tried again at once
            // the class only: a message may quote the feed or the stored content
            fail("import-failed", e.getClass().getSimpleName(), true);
        }
    }

    private void load(List<TransitStopDto> stops) throws IOException, InterruptedException, FeedException {
        if (stops.isEmpty()) {
            store.removeTimetable();
        }
        TimetableStore.State state = store.state();
        // ask for a newer build only when the loaded one has already served these stops
        boolean conditional = state.indexBuiltAt() != null && (stops.isEmpty() || state.filteredFor(stops));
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
            Optional<StopTimetable> timetable = stops.isEmpty() ? Optional.empty()
                    : TimetableImport.read(archive, stops, builtAt, limits);
            store.switchOver(archive, limits, builtAt, answer.etag(), answer.lastModified(), stops, timetable);
            int known = timetable.map(loaded -> loaded.platforms().size()).orElse(0);
            if (known < stops.size()) {
                LOG.warnf("Timetable loaded, but it does not know %d of the %d configured stops",
                        stops.size() - known, stops.size());
            } else {
                LOG.info("Timetable loaded");
            }
        } finally {
            Files.deleteIfExists(archive);
        }
    }

    /**
     * @param downloaded in vain: the same build will hardly do better, so each time in a
     *                   row it waits twice as long. Without internet it does not.
     */
    private void fail(String code, String reason, boolean downloaded) {
        Failure last = failure;
        Duration wait = last == null ? RETRY_AFTER
                : downloaded ? last.retryAfter().multipliedBy(2) : last.retryAfter();
        failure = new Failure(Instant.now(), wait.compareTo(MAX_RETRY_AFTER) < 0 ? wait : MAX_RETRY_AFTER);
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
