package de.gxp.modules.umgebung.control;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Locale;

import de.gxp.modules.umgebung.entity.UmgebungPart;
import io.quarkus.narayana.jta.QuarkusTransaction;
import jakarta.enterprise.context.ApplicationScoped;

/** What the box keeps of the area, in the module's tables. Every method is its own transaction. */
@ApplicationScoped
class AreaStore {

    enum Status {
        RUNNING, FINISHED, FAILED;

        private String stored() {
            return name().toLowerCase(Locale.ROOT);
        }
    }

    /**
     * @param status    of the last run, {@code null} before the first; it says nothing of the data
     * @param error     {@code null} unless it failed
     * @param endedAt   {@code null} while it runs
     * @param area      of the stored data, {@code null} without any
     * @param source    the build or the extracts it was made from
     * @param loadedAt  when it was stored
     */
    record State(Status status, String error, Instant startedAt, Instant endedAt, String area, String source,
            Instant loadedAt) {

        static final State NONE = new State(null, null, null, null, null, null, null);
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
        return QuarkusTransaction.requiringNew().call(() -> {
            UmgebungPart row = repository.find(part);
            return row == null ? State.NONE
                    : new State(Status.valueOf(row.status.toUpperCase(Locale.ROOT)), row.error,
                            row.startedAt, row.endedAt, row.area, row.source, row.loadedAt);
        });
    }

    boolean holds(AreaPart part, MapArea area, String source) {
        State state = state(part);
        return area.key().equals(state.area()) && source.equals(state.source());
    }

    void started(AreaPart part) {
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

    /** Readers see the old places or the new. */
    void replacePlaces(MapArea area, String source, Collection<Place> places) {
        QuarkusTransaction.requiringNew().timeout(TIMEOUT_SECONDS).run(() -> {
            repository.clearPlaces();
            List<Place> batch = new ArrayList<>();
            for (Place place : places) {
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
        return row;
    }
}
