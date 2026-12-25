package de.gxp.modules.transit.control;

import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.atomic.AtomicBoolean;

import org.jboss.logging.Logger;

import de.gxp.api.model.TransitStopDto;
import de.gxp.modulespi.OfferedPlace;
import de.gxp.modulespi.OfferedRoute;
import jakarta.annotation.PreDestroy;
import jakarta.enterprise.context.ApplicationScoped;

/**
 * The stored stops with their lines, for the map of another module. Its guests do
 * not wait for the timetable: when that is not in memory, a thread of its own reads
 * what is stored, and until then the lines are not known. Nothing here loads a new one.
 */
@ApplicationScoped
class OfferedStops {

    private static final Logger LOG = Logger.getLogger(OfferedStops.class);
    /** The lines are those of the coming days: they hardly change within one. */
    private static final Duration HOLDS = Duration.ofHours(1);
    /** Of several modes the first one stands for the stop. */
    private static final List<String> KINDS = List.of("train", "subway", "tram", "boat", "cable-car", "bus");

    /** @param kind {@code null} without a mode that has a symbol */
    private record Served(List<String> lines, String kind) {
    }

    /**
     * @param revision of the timetable it was read from
     * @param served   by stop key; no entry for a stop without data
     */
    private record Known(String revision, List<TransitStopDto> stops, Instant at, Map<String, Served> served) {

        boolean isOf(TimetableStore.State state, List<TransitStopDto> asked) {
            return revision.equals(state.revision()) && stops.equals(asked);
        }

        boolean isFresh(Instant now) {
            // read later than now means the clock went back
            return !now.isBefore(at) && now.isBefore(at.plus(HOLDS));
        }
    }

    private final TimetableStore timetables;
    private final ExecutorService executor = TimetableLoader.worker("transit-places");
    private final AtomicBoolean reading = new AtomicBoolean();
    private volatile Known known;

    OfferedStops(TimetableStore timetables) {
        this.timetables = timetables;
    }

    @PreDestroy
    void close() {
        executor.shutdownNow();
    }

    /** @param stops the stored ones */
    List<OfferedPlace> places(List<TransitStopDto> stops) {
        Map<String, Served> served = served(timetables.state(), stops);
        return stops.stream().map(stop -> {
            String key = TimetableStore.key(stop);
            Served here = served.get(key);
            return new OfferedPlace(key, here == null ? null : here.kind(), stop.getName(), stop.getLat(),
                    stop.getLon(), here == null ? null : here.lines());
        }).toList();
    }

    /** {@code null} for an unknown stop or line, and while the timetable is not in memory. */
    OfferedRoute route(List<TransitStopDto> stops, String key, String line) {
        TransitStopDto stop = stops.stream().filter(stored -> TimetableStore.key(stored).equals(key)).findFirst()
                .orElse(null);
        TimetableStore.State state = timetables.state();
        if (stop == null || served(state, stops).isEmpty()) {
            return null;
        }
        StopTimetable timetable = timetables.inMemory(state, stops);
        return timetable == null ? null : LineRoute.of(timetable, stop, line, Instant.now());
    }

    /** What is known, and a look into the timetable in the background when that is missing or old. */
    private Map<String, Served> served(TimetableStore.State state, List<TransitStopDto> stops) {
        Instant now = Instant.now();
        if (stops.stream().noneMatch(state::hasDataFor) || !Departures.holds(state.timetableBuiltAt(), now)) {
            return Map.of();
        }
        Known last = known;
        boolean same = last != null && last.isOf(state, stops);
        if ((!same || !last.isFresh(now)) && reading.compareAndSet(false, true)) {
            executor.execute(() -> read(state, List.copyOf(stops)));
        }
        return same ? last.served() : Map.of();
    }

    private void read(TimetableStore.State state, List<TransitStopDto> stops) {
        Map<String, Served> served = Map.of();
        Instant now = Instant.now();
        try {
            served = served(timetables.timetable(state, stops), stops, now);
        } catch (RuntimeException | Error e) {
            // an Error too, above all out of memory; it is tried again when this is no longer fresh
            LOG.warnf("Lines of the stops not read: %s", e.getClass().getSimpleName());
        } finally {
            known = new Known(state.revision(), stops, now, served);
            reading.set(false);
        }
    }

    private static Map<String, Served> served(StopTimetable timetable, List<TransitStopDto> stops, Instant now) {
        Departures.Board board = Departures.board(timetable, Map.of(), now);
        Map<String, Served> served = new HashMap<>();
        for (TransitStopDto stop : stops) {
            String key = TimetableStore.key(stop);
            if (!Departures.lacksData(board, List.of(key))) {
                served.put(key, new Served(board.lines().getOrDefault(key, List.of()), board.departing().stream()
                        .filter(boarding -> boarding.stop().equals(key))
                        .map(boarding -> KINDS.indexOf(kind(boarding.trip().mode())))
                        .filter(rank -> rank >= 0)
                        .min(Integer::compare).map(KINDS::get).orElse(null)));
            }
        }
        return served;
    }

    /** The symbol of a mode of transport, see {@link TimetableImport#mode}. */
    private static String kind(String mode) {
        return switch (mode) {
            case "RAIL", "REGIONAL_RAIL", "SUBURBAN", "HIGHSPEED_RAIL", "LONG_DISTANCE", "NIGHT_RAIL" -> "train";
            case "SUBWAY" -> "subway";
            case "TRAM" -> "tram";
            case "FERRY" -> "boat";
            case "CABLE_CAR", "AERIAL_LIFT", "FUNICULAR" -> "cable-car";
            case "BUS", "COACH", "ODM" -> "bus";
            default -> "";
        };
    }
}
