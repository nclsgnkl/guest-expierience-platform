package de.gxp.modules.weather.control;

import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Objects;
import java.util.Optional;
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
 * someone looks at the weather. A failed run leaves what is stored. Logs name
 * neither the address nor the station nor the answer.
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

    private static final Logger LOG = Logger.getLogger(ForecastLoader.class);

    private static final String PLACEHOLDER = "{station}";
    private static final String DEFAULT_URL = "https://opendata.dwd.de/weather/local_forecasts/mos/MOSMIX_L/"
            + "single_stations/" + PLACEHOLDER + "/kml/MOSMIX_L_LATEST_" + PLACEHOLDER + ".kmz";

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
    /** The station of the last run and its start, by {@link System#nanoTime()}. */
    private String startedFor;
    private long startedAt;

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
                again |= !Objects.equals(station, startedFor);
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
        try {
            String station = configured.get();
            synchronized (this) {
                startedFor = station;
                startedAt = System.nanoTime();
            }
            if (station != null) {
                keep(load(station), configured);
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (RuntimeException | Error e) {
            LOG.warnf("State of the forecast not read or stored: %s", e.getClass().getSimpleName());
        }
    }

    /** Unless the station was changed meanwhile. */
    private void keep(ForecastStore.State state, Supplier<String> configured) {
        synchronized (switching) {
            if (state.station().equals(configured.get())) {
                store.save(state);
                return;
            }
        }
        synchronized (this) {
            again = true;
        }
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
        // it becomes part of the address; the check when it was stored is far from here
        if (!Stations.isId(station)) {
            throw new ForecastException("station-unknown", "no id");
        }
        String etag = held.hours().isEmpty() ? null : held.etag();
        WeatherDownload.Answer answer = download.fetch(url.replace(PLACEHOLDER, station), etag);
        if (answer.status() == 304 && etag != null) {
            return held.checked(station, clock.instant(), null);
        }
        if (answer.status() == 404) {
            throw new ForecastException("station-unknown", "HTTP 404");
        }
        if (answer.status() != 200) {
            throw new IOException("HTTP " + answer.status());
        }
        MosmixFile.Run run = MosmixFile.read(answer.body(), limits.unpacked());
        Instant now = clock.instant();
        return new ForecastStore.State(station, answer.etag(), run.issuedAt(), now, null,
                Forecasts.merged(run, held, property.timeZone(), now));
    }
}
