package de.gxp.modules.weather.control;

import java.io.IOException;
import java.time.Duration;
import java.util.List;
import java.util.Optional;

import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;

import jakarta.annotation.PreDestroy;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;

/**
 * The list of forecast stations, in memory: loaded when a manager searches and
 * then held for days. Whoever searches meanwhile waits for the same load. Logs
 * name neither the address nor the answer.
 */
@ApplicationScoped
class StationCatalogue {

    /**
     * @param keep       how long a loaded list is good
     * @param retryAfter how long an older one serves on after a failed load
     * @param timeout    for the download
     * @param bytes      the largest list taken
     */
    record Limits(Duration keep, Duration retryAfter, Duration timeout, int bytes) {

        static final Limits DEFAULT = new Limits(Duration.ofDays(7), Duration.ofMinutes(10),
                Duration.ofSeconds(20), 5 << 20);
    }

    private static final Logger LOG = Logger.getLogger(StationCatalogue.class);

    private static final String DEFAULT_URL = "https://www.dwd.de/DE/leistungen/met_verfahren_mosmix/"
            + "mosmix_stationskatalog.cfg?view=nasPublication";

    private final String url;
    private final Limits limits;
    private final WeatherDownload download;
    private List<Stations.Station> held = List.of();
    /** Both by {@link System#nanoTime()}. */
    private long loadedAt;
    private Long failedAt;

    @Inject
    StationCatalogue(@ConfigProperty(name = "gxp.weather.stations-url") Optional<String> url,
            @ConfigProperty(name = "quarkus.application.version") String version) {
        this(url.map(String::strip).orElse(DEFAULT_URL), "gxp-backend/" + version, Limits.DEFAULT);
    }

    StationCatalogue(String url, String userAgent, Limits limits) {
        this.url = url;
        this.limits = limits;
        this.download = new WeatherDownload(userAgent, limits.timeout(), limits.bytes());
    }

    @PreDestroy
    void close() {
        download.close();
    }

    /** Empty when there is none and none can be loaded. */
    List<Stations.Station> stations() {
        long asked = System.nanoTime();
        synchronized (this) {
            if (due(asked)) {
                load();
            }
            return held;
        }
    }

    /** For tests: as if nothing had been loaded yet. */
    synchronized void forget() {
        held = List.of();
        failedAt = null;
    }

    private boolean due(long asked) {
        if (!held.isEmpty() && asked - loadedAt < limits.keep().toNanos()) {
            return false;
        }
        if (failedAt == null) {
            return true;
        }
        long sinceFailure = asked - failedAt;
        // negative: it failed while this search waited for it
        return sinceFailure >= (held.isEmpty() ? 0 : limits.retryAfter().toNanos());
    }

    private void load() {
        try {
            List<Stations.Station> stations = Stations.parse(download.fetch(url));
            if (stations.isEmpty()) {
                throw new IOException("no stations in the answer");
            }
            held = stations;
            loadedAt = System.nanoTime();
            failedAt = null;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (IOException | RuntimeException e) {
            failedAt = System.nanoTime();
            LOG.warnf("List of forecast stations not loaded: %s",
                    e instanceof IOException ? e.getMessage() : e.getClass().getSimpleName());
        }
    }
}
