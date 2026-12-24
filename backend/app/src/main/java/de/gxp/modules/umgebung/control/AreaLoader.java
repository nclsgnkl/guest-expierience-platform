package de.gxp.modules.umgebung.control;

import java.io.IOException;
import java.util.Optional;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;

import com.fasterxml.jackson.databind.ObjectMapper;

import jakarta.annotation.PreDestroy;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;

/**
 * Loads what lies around the property in the background, one run at a time and in
 * it one part after the other. A failed part leaves what is stored of it, and the
 * other part alone. Logs name neither the area nor the address nor the answer.
 */
@ApplicationScoped
class AreaLoader {

    private static final Logger LOG = Logger.getLogger(AreaLoader.class);

    private static final String DEFAULT_BUILDS_URL = "https://build-metadata.protomaps.dev/builds.json";
    private static final String DEFAULT_MAP_URL = "https://build.protomaps.com/";
    private static final String DEFAULT_EXTRACTS_URL = "https://download.geofabrik.de/index-v1.json";

    private final AreaStore store;
    private final MapImport map;
    private final PlaceImport places;
    private final ExecutorService executor;
    private boolean running;

    /** Brings one part up to date. */
    private interface Step {
        void run() throws LoadException, IOException, InterruptedException;
    }

    @Inject
    AreaLoader(AreaStore store, ObjectMapper mapper,
            @ConfigProperty(name = "gxp.umgebung.builds-url") Optional<String> buildsUrl,
            @ConfigProperty(name = "gxp.umgebung.map-url") Optional<String> mapUrl,
            @ConfigProperty(name = "gxp.umgebung.extracts-url") Optional<String> extractsUrl,
            @ConfigProperty(name = "quarkus.application.version") String version) {
        this(store, new MapImport(store, mapper, buildsUrl.map(String::strip).orElse(DEFAULT_BUILDS_URL),
                mapUrl.map(String::strip).orElse(DEFAULT_MAP_URL), "gxp-backend/" + version,
                MapImport.Limits.DEFAULT),
                new PlaceImport(store, mapper, extractsUrl.map(String::strip).orElse(DEFAULT_EXTRACTS_URL),
                        "gxp-backend/" + version, PlaceImport.Limits.DEFAULT));
    }

    AreaLoader(AreaStore store, MapImport map, PlaceImport places) {
        this.store = store;
        this.map = map;
        this.places = places;
        ClassLoader loader = AreaLoader.class.getClassLoader();
        this.executor = Executors.newSingleThreadExecutor(task -> {
            Thread thread = new Thread(task, "umgebung-loader");
            thread.setDaemon(true);
            thread.setContextClassLoader(loader);
            return thread;
        });
    }

    @PreDestroy
    void close() {
        executor.shutdownNow();
    }

    synchronized boolean loading() {
        return running;
    }

    /** @return {@code false}, and nothing is started, while a run is going on */
    synchronized boolean start(MapArea area) {
        if (running) {
            return false;
        }
        executor.execute(() -> run(area));
        running = true;
        return true;
    }

    /** The stored state, except that a run cut off with the process has failed. */
    AreaStore.State state(AreaPart part) {
        boolean before = loading();
        AreaStore.State state = store.state(part);
        // asked twice: a run may have started or ended in between
        return state.status() != AreaStore.Status.RUNNING || before || loading() ? state
                : new AreaStore.State(AreaStore.Status.FAILED, LoadException.INTERRUPTED, state.startedAt(), null,
                        state.area(), state.source(), state.loadedAt());
    }

    private void run(MapArea area) {
        try {
            load(AreaPart.MAP, () -> map.load(area));
            load(AreaPart.PLACES, () -> places.load(area));
        } catch (InterruptedException e) {
            // shutting down; the part stays marked as running
            Thread.currentThread().interrupt();
        } finally {
            synchronized (this) {
                running = false;
            }
        }
    }

    private void load(AreaPart part, Step step) throws InterruptedException {
        try {
            store.started(part);
            step.run();
        } catch (LoadException e) {
            fail(part, e.code, e.getMessage());
        } catch (IOException e) {
            fail(part, LoadException.IMPORT_FAILED, e.getClass().getSimpleName());
        } catch (RuntimeException | Error e) {
            // an Error too, above all out of memory: the next part and run must still come.
            // the class only: a message may quote the answer or the area
            fail(part, LoadException.IMPORT_FAILED, e.getClass().getSimpleName());
        }
    }

    private void fail(AreaPart part, String code, String reason) {
        LOG.warnf("Loading the %s failed: %s (%s)", part.key, code, reason);
        try {
            store.failed(part, code);
        } catch (RuntimeException | Error e) {
            LOG.warnf("State of the %s not stored: %s", part.key, e.getClass().getSimpleName());
        }
    }
}
