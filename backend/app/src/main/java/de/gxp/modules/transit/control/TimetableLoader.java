package de.gxp.modules.transit.control;

import java.io.IOException;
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
import io.quarkus.runtime.StartupEvent;
import jakarta.annotation.PreDestroy;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import jakarta.inject.Inject;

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
    private static final String[] NEEDED = { "agency.txt", "stops.txt", "routes.txt", "trips.txt", "stop_times.txt" };

    private final TimetableStore store;
    private final String url;
    private final Path directory;
    private final FeedDownload download;
    private final ExecutorService executor;
    private boolean running;
    private boolean again;
    private volatile Failure failure;

    /** @param retryAfter how long to hold back what nobody asked for */
    private record Failure(Instant at, Duration retryAfter) {
    }

    @Inject
    TimetableLoader(TimetableStore store,
            @ConfigProperty(name = "gxp.transit.static-url") Optional<String> url,
            @ConfigProperty(name = "quarkus.application.version") String version) {
        this(store, url, version, Path.of(System.getProperty("java.io.tmpdir")));
    }

    /** @param directory where a download lies while it is read */
    TimetableLoader(TimetableStore store, Optional<String> url, String version, Path directory) {
        this.store = store;
        this.directory = directory;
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

    void onStart(@Observes StartupEvent event) {
        ArchiveFile.removeLeftBehind(directory);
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
        try (ArchiveFile archive = ArchiveFile.create(directory)) {
            FeedDownload.Answer answer = download.fetch(url, archive,
                    conditional ? state.etag() : null, conditional ? state.lastModified() : null);
            if (answer.unchanged()) {
                store.checked();
                return;
            }
            Instant builtAt = builtAt(answer.lastModified());
            Optional<StopTimetable> timetable = Optional.empty();
            try (GtfsZip zip = archive.open(GtfsZip.Limits.DEFAULT)) {
                requireTables(zip);
                if (!stops.isEmpty()) {
                    timetable = TimetableImport.read(zip, stops, builtAt);
                }
                store.switchOver(zip, builtAt, answer.etag(), answer.lastModified(), stops, timetable);
            }
            int known = timetable.map(loaded -> loaded.platforms().size()).orElse(0);
            if (known < stops.size()) {
                LOG.warnf("Timetable loaded, but it does not know %d of the %d configured stops",
                        stops.size() - known, stops.size());
            } else {
                LOG.info("Timetable loaded");
            }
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
    private static void requireTables(GtfsZip zip) throws GtfsException {
        for (String table : NEEDED) {
            if (!zip.has(table)) {
                throw new GtfsException("missing table " + table);
            }
        }
        if (!zip.has("calendar.txt") && !zip.has("calendar_dates.txt")) {
            throw new GtfsException("no calendar");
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
}
