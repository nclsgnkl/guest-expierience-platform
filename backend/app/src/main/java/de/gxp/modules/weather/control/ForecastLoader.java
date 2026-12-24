package de.gxp.modules.weather.control;

import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.Objects;
import java.util.Optional;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Supplier;

import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;

import de.gxp.modulespi.PropertyTimeZone;
import jakarta.annotation.PreDestroy;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;

/**
 * Loads the station's forecast in the background, one run at a time, when
 * someone looks at the weather. A failed run leaves what is stored. When the
 * forecast begins after local midnight, an earlier one is loaded after it for the
 * hours before. Logs name neither the address nor the station nor the answer.
 */
@ApplicationScoped
class ForecastLoader {

    /**
     * @param keep       how long after a load the source is left alone
     * @param retryAfter the same after a failed one
     * @param timeout    for the download
     * @param packed     the largest file taken
     * @param unpacked   the largest it may become
     */
    record Limits(Duration keep, Duration retryAfter, Duration timeout, int packed, int unpacked) {

        static final Limits DEFAULT = new Limits(Duration.ofMinutes(60), Duration.ofMinutes(10),
                Duration.ofSeconds(30), 2 << 20, MosmixFile.MAX_BYTES);
    }

    /** What is stored for the station, and whether a load is going on that may bring more. */
    record View(ForecastStore.State state, boolean loading) {
    }

    /** A run of the source other than the latest. */
    private record EarlierRun(String station, Instant issuedAt) {
    }

    private static final Logger LOG = Logger.getLogger(ForecastLoader.class);

    private static final String STATION = "{station}";
    /** Without it in the address there are no earlier runs to ask for. */
    private static final String RUN = "{run}";
    private static final String LATEST = "LATEST";
    /** How the source names its earlier runs: by the hour of issue. */
    private static final DateTimeFormatter ISSUE = DateTimeFormatter.ofPattern("yyyyMMddHH")
            .withZone(ZoneOffset.UTC);
    private static final String DEFAULT_URL = "https://opendata.dwd.de/weather/local_forecasts/mos/MOSMIX_L/"
            + "single_stations/" + STATION + "/kml/MOSMIX_L_" + RUN + "_" + STATION + ".kmz";

    private final ForecastStore store;
    private final PropertyTimeZone property;
    private final String url;
    private final Limits limits;
    private final Clock clock;
    private final WeatherDownload download;
    private final ExecutorService executor;
    /** Held while a run stores its result and while a change of the station drops it, so never both. */
    private final Object switching = new Object();
    private boolean running;
    private boolean again;
    /** Of the run going on; completed when the station changes, so that the new one need not wait for it. */
    private volatile CompletableFuture<Void> abandoned = new CompletableFuture<>();
    /** The station of the last run and its start, by {@link System#nanoTime()}. */
    private String startedFor;
    private long startedAt;
    /** Not worth asking for again; a run that failed on the way is. */
    private volatile EarlierRun settled;

    @Inject
    ForecastLoader(ForecastStore store, PropertyTimeZone property,
            @ConfigProperty(name = "gxp.weather.forecast-url") Optional<String> url,
            @ConfigProperty(name = "quarkus.application.version") String version) {
        this(store, property, url.map(String::strip).orElse(DEFAULT_URL), "gxp-backend/" + version, Limits.DEFAULT,
                Clock.systemUTC());
    }

    ForecastLoader(ForecastStore store, PropertyTimeZone property, String url, String userAgent, Limits limits,
            Clock clock) {
        this.store = store;
        this.property = property;
        this.url = url;
        this.limits = limits;
        this.clock = clock;
        this.download = new WeatherDownload(userAgent, limits.timeout(), limits.packed());
        ClassLoader loader = ForecastLoader.class.getClassLoader();
        this.executor = Executors.newSingleThreadExecutor(task -> {
            Thread thread = new Thread(task, "weather-forecast");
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

    /** For tests: as if nothing had been loaded since the start. */
    synchronized void forget() {
        startedFor = null;
        settled = null;
    }

    /**
     * What is stored for the station; starts a load when that is due, and does not
     * wait for it.
     *
     * @param configured reads the id of the station stored in the content
     */
    View view(String station, Supplier<String> configured) {
        // each time before the state: a run that has ended has stored it
        boolean loading = loading();
        ForecastStore.State state = store.state(station);
        if (due(state)) {
            request(station, configured);
            loading = loading();
            state = store.state(station);
        }
        return new View(state, loading);
    }

    /**
     * The content was written. Drops the forecast of another station and loads the
     * one of a new station at once.
     *
     * @param configured {@code null} from it means none
     */
    void stationStored(Supplier<String> configured) {
        String station;
        synchronized (switching) {
            station = configured.get();
            if (Objects.equals(station, store.state().station())) {
                return;
            }
            store.clear();
        }
        synchronized (this) {
            if (running) {
                // a run for this very station is as good as another
                if (!Objects.equals(station, startedFor)) {
                    again = true;
                    abandoned.complete(null);
                }
            } else if (station != null) {
                start(configured);
            }
        }
    }

    private boolean due(ForecastStore.State state) {
        Instant now = clock.instant();
        // checked later than now means the clock went back
        return state.checkedAt() == null || now.isBefore(state.checkedAt())
                || !now.isBefore(state.checkedAt().plus(state.error() == null ? limits.keep() : limits.retryAfter()));
    }

    private synchronized void request(String station, Supplier<String> configured) {
        // the last run may not have been able to store that it failed
        boolean justTried = station.equals(startedFor)
                && System.nanoTime() - startedAt < limits.retryAfter().toNanos();
        if (!running && !justTried) {
            start(configured);
        }
    }

    private synchronized void start(Supplier<String> configured) {
        running = true;
        executor.execute(() -> drain(configured));
    }

    private void drain(Supplier<String> configured) {
        boolean more = true;
        try {
            while (more) {
                run(configured);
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

    private void run(Supplier<String> configured) {
        synchronized (this) {
            // before the station is read: a change from here on ends this run
            abandoned = new CompletableFuture<>();
            startedFor = null;
        }
        try {
            String station = configured.get();
            synchronized (this) {
                startedFor = station;
                startedAt = System.nanoTime();
            }
            if (station != null) {
                ForecastStore.State state = load(station);
                if (keep(state, configured) && state.error() == null) {
                    addEarlierHours(state, configured);
                }
            }
        } catch (CancellationException e) {
            LOG.debug("Load of the forecast ended: another station");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (RuntimeException | Error e) {
            LOG.warnf("State of the forecast not read or stored: %s", e.getClass().getSimpleName());
        }
    }

    /** Unless the station was changed meanwhile: {@code false}. */
    private boolean keep(ForecastStore.State state, Supplier<String> configured) {
        synchronized (switching) {
            if (state.station().equals(configured.get())) {
                store.save(state);
                return true;
            }
        }
        synchronized (this) {
            again = true;
        }
        return false;
    }

    /** An extra: the forecast is stored already and stays as it is when this fails. */
    private void addEarlierHours(ForecastStore.State state, Supplier<String> configured)
            throws InterruptedException {
        ZoneId zone = property.timeZone();
        Instant now = clock.instant();
        if (!url.contains(RUN) || !Forecasts.beginsLate(state, zone, now)) {
            return;
        }
        EarlierRun wanted = new EarlierRun(state.station(), Forecasts.issueBeforeMidnight(zone, now));
        if (wanted.equals(settled) || !wanted.issuedAt().isBefore(state.issuedAt())) {
            return;
        }
        MosmixFile.Run run;
        try {
            run = fetch(wanted);
            settled = wanted;
        } catch (IOException e) {
            if (e instanceof ForecastException) {
                settled = wanted;
            }
            LOG.warnf("Earlier hours of the forecast not loaded: %s", e.getMessage());
            return;
        }
        keep(new ForecastStore.State(state.station(), state.etag(), state.issuedAt(), state.checkedAt(), null,
                Forecasts.completed(state, run, zone, now)), configured);
    }

    private MosmixFile.Run fetch(EarlierRun wanted) throws IOException, InterruptedException {
        WeatherDownload.Answer answer = download.fetch(
                address(wanted.station(), ISSUE.format(wanted.issuedAt())), null, abandoned);
        if (answer.status() == 404) {
            throw new ForecastException("forecast-missing", "HTTP 404");
        }
        requireOk(answer);
        MosmixFile.Run run = MosmixFile.read(answer.body(), limits.unpacked());
        if (!wanted.equals(new EarlierRun(run.station(), run.issuedAt()))) {
            throw new ForecastException("forecast-invalid", "another station or run");
        }
        return run;
    }

    /** What to store after asking the source, whatever came of it. */
    private ForecastStore.State load(String station) throws InterruptedException {
        ForecastStore.State held = store.state(station);
        String code;
        String reason;
        try {
            return fetch(station, held);
        } catch (ForecastException e) {
            code = e.code;
            reason = e.getMessage();
        } catch (IOException e) {
            code = "download-failed";
            reason = e.getMessage();
        } catch (CancellationException e) {
            throw e;
        } catch (RuntimeException | Error e) {
            // the class only: a message may quote the file or the address
            code = "load-failed";
            reason = e.getClass().getSimpleName();
        }
        LOG.warnf("Forecast not loaded: %s (%s)", code, reason);
        return held.checked(station, clock.instant(), code);
    }

    private ForecastStore.State fetch(String station, ForecastStore.State held)
            throws IOException, InterruptedException {
        String etag = held.hours().isEmpty() ? null : held.etag();
        WeatherDownload.Answer answer = download.fetch(address(station, LATEST), etag, abandoned);
        if (answer.status() == 304 && etag != null) {
            return held.checked(station, clock.instant(), null);
        }
        if (answer.status() == 404) {
            throw new ForecastException("station-unknown", "HTTP 404");
        }
        requireOk(answer);
        MosmixFile.Run run = MosmixFile.read(answer.body(), limits.unpacked());
        Instant now = clock.instant();
        return new ForecastStore.State(station, answer.etag(), run.issuedAt(), now, null,
                Forecasts.merged(run, held, property.timeZone(), now));
    }

    private String address(String station, String run) throws ForecastException {
        // the check when it was stored is far from here
        if (!Stations.isId(station)) {
            throw new ForecastException("station-unknown", "no id");
        }
        return url.replace(STATION, station).replace(RUN, run);
    }

    private static void requireOk(WeatherDownload.Answer answer) throws IOException {
        if (answer.status() != 200) {
            throw new IOException("HTTP " + answer.status());
        }
    }
}
