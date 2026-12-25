package de.gxp.modules.umgebung.control;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.stream.Collectors;

import de.gxp.modules.umgebung.entity.UmgebungPart;
import io.quarkus.narayana.jta.QuarkusTransaction;
import jakarta.enterprise.context.ApplicationScoped;

/** What the box keeps of the area, in the module's tables. Every change is its own transaction. */
@ApplicationScoped
class AreaStore {

    enum Status {
        RUNNING, FINISHED, FAILED;

        private String stored() {
            return name().toLowerCase(Locale.ROOT);
        }
    }

    /**
     * @param status    of the last run, {@code null} before the first; it says nothing of the data.
     *                  Also {@code null} when it went well and its data are gone
     * @param error     {@code null} unless it failed
     * @param endedAt   {@code null} while it runs
     * @param area      of the stored data, {@code null} without any
     * @param source    the build or the extracts it was made from
     * @param loadedAt  when it was stored
     * @param tried     the area of the last run
     * @param attempts  runs for it since the last one that went well, the last included
     * @param askedAt   when a manager last asked for a run, {@code null} if never
     */
    record State(Status status, String error, Instant startedAt, Instant endedAt, String area, String source,
            Instant loadedAt, String tried, int attempts, Instant askedAt) {

        static final State NONE = new State(null, null, null, null, null, null, null, null, 0, null);

        State interrupted() {
            return new State(Status.FAILED, LoadException.INTERRUPTED, startedAt, null, area, source, loadedAt, tried,
                    attempts, askedAt);
        }

        /** The data are gone, though not the row: a backup leaves out the tiles. */
        private State withoutData() {
            return new State(status == Status.FINISHED ? null : status, error, startedAt, endedAt, null, null, null,
                    tried, attempts, askedAt);
        }
    }

    /** Writing the tiles can take longer than the default on a small box. */
    private static final int TIMEOUT_SECONDS = 15 * 60;
    private static final int BATCH_TILES = 500;
    private static final int BATCH_PLACES = 1000;
    private static final int BATCH_BYTES = 4 << 20;

    private final AreaRepository repository;

    AreaStore(AreaRepository repository) {
        this.repository = repository;
    }

    State state(AreaPart part) {
        return QuarkusTransaction.joiningExisting().call(() -> {
            UmgebungPart row = repository.find(part);
            if (row == null) {
                return State.NONE;
            }
            State state = new State(Status.valueOf(row.status.toUpperCase(Locale.ROOT)), row.error,
                    row.startedAt, row.endedAt, row.area, row.source, row.loadedAt, row.tried,
                    row.attempts, row.askedAt);
            return part == AreaPart.MAP && row.area != null && !repository.hasTiles() ? state.withoutData() : state;
        });
    }

    boolean holds(AreaPart part, MapArea area, String source) {
        State state = state(part);
        return area.key().equals(state.area()) && source.equals(state.source());
    }

    /** @param asked a manager wants it */
    void started(AreaPart part, MapArea area, boolean asked) {
        QuarkusTransaction.requiringNew().run(() -> {
            UmgebungPart row = repository.find(part);
            boolean first = row == null;
            if (first) {
                row = new UmgebungPart();
                row.part = part.key;
            }
            row.status = Status.RUNNING.stored();
            row.error = null;
            row.startedAt = Instant.now();
            row.endedAt = null;
            row.attempts = area.key().equals(row.tried) ? row.attempts + 1 : 1;
            row.tried = area.key();
            if (asked) {
                row.askedAt = row.startedAt;
            }
            if (first) {
                repository.add(row);
            }
        });
    }

    /** The source has nothing newer. */
    void unchanged(AreaPart part) {
        QuarkusTransaction.requiringNew().run(() -> end(part, Status.FINISHED, null));
    }

    void failed(AreaPart part, String code) {
        QuarkusTransaction.requiringNew().run(() -> end(part, Status.FAILED, code));
    }

    /** Readers see the old map or the new, and with a broken tile the old one stays. */
    void replaceMap(MapArea area, String build, TileFile tiles) throws LoadException {
        try {
            QuarkusTransaction.requiringNew().timeout(TIMEOUT_SECONDS).run(() -> {
                repository.clearTiles();
                insert(tiles);
                stored(AreaPart.MAP, area, build);
            });
        } catch (UncheckedIOException e) {
            throw LoadException.invalid("broken tile");
        }
    }

    /**
     * The tile as the source packs it; {@code null} when the map has none there or is
     * no longer the one loaded at that time.
     */
    byte[] tile(Tile tile, Instant loadedAt) {
        return QuarkusTransaction.joiningExisting().call(() -> repository.tile(tile, loadedAt)).orElse(null);
    }

    /**
     * Readers see the old places or the new.
     *
     * @param kept ids that stay known as they were when the new places lack them
     */
    void replacePlaces(MapArea area, String source, Collection<Place> places, Supplier<Set<String>> kept) {
        QuarkusTransaction.requiringNew().timeout(TIMEOUT_SECONDS).run(() -> {
            List<KnownPlace> all = KnownPlace.each(places, lacking(places, kept.get()));
            repository.clearPlaces();
            List<KnownPlace> batch = new ArrayList<>();
            for (KnownPlace place : all) {
                batch.add(place);
                if (batch.size() == BATCH_PLACES) {
                    repository.insertPlaces(batch);
                    batch.clear();
                }
            }
            repository.insertPlaces(batch);
            stored(AreaPart.PLACES, area, source);
        });
    }

    /** What is stored of the ids and not among the places. */
    private List<Place> lacking(Collection<Place> places, Set<String> ids) {
        Set<String> lacking = new HashSet<>(ids);
        places.forEach(place -> lacking.remove(place.id()));
        Map<String, KnownPlace> stored = places(lacking);
        Map<String, KnownPlace> shown = places(stored.values().stream().map(KnownPlace::shownAs).toList());
        return stored.values().stream().map(known -> known.place().filledFrom(shown.containsKey(known.shownAs())
                ? shown.get(known.shownAs()).place() : known.place())).toList();
    }

    /** Those of the ids that are stored, by id. */
    Map<String, KnownPlace> places(Collection<String> ids) {
        return ids.isEmpty() ? Map.of() : QuarkusTransaction.joiningExisting().call(() -> repository.places(ids))
                .stream().collect(Collectors.toMap(known -> known.place().id(), Function.identity()));
    }

    /** Those that are shown or kept for the manager, by names as the search compares them. */
    List<KnownPlace> placesCalled(Collection<String> names) {
        return names.isEmpty() ? List.of()
                : QuarkusTransaction.joiningExisting().call(() -> repository.placesCalled(names));
    }

    List<Spot> spots(Collection<String> categories) {
        return QuarkusTransaction.joiningExisting().call(() -> repository.spots(categories));
    }

    List<Spot> spotsNamed(Collection<String> words) {
        return QuarkusTransaction.joiningExisting().call(() -> repository.spotsNamed(words));
    }

    private void insert(TileFile file) {
        List<Tile> tiles = new ArrayList<>();
        List<byte[]> data = new ArrayList<>();
        long[] bytes = new long[1];
        Runnable flush = () -> {
            repository.insertTiles(tiles, data);
            tiles.clear();
            data.clear();
            bytes[0] = 0;
        };
        try {
            file.forEach((tile, packed) -> {
                tiles.add(tile);
                data.add(packed);
                bytes[0] += packed.length;
                if (tiles.size() == BATCH_TILES || bytes[0] >= BATCH_BYTES) {
                    flush.run();
                }
            });
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        if (!tiles.isEmpty()) {
            flush.run();
        }
    }

    private void stored(AreaPart part, MapArea area, String source) {
        UmgebungPart row = end(part, Status.FINISHED, null);
        row.area = area.key();
        row.source = source;
        row.loadedAt = row.endedAt;
    }

    private UmgebungPart end(AreaPart part, Status status, String error) {
        UmgebungPart row = repository.find(part);
        row.status = status.stored();
        row.error = error;
        row.endedAt = Instant.now();
        if (status == Status.FINISHED) {
            row.attempts = 0;
        }
        return row;
    }
}
