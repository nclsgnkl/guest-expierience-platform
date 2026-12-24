package de.gxp.modules.umgebung.control;

import java.util.List;

import de.gxp.modules.umgebung.entity.UmgebungPart;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.persistence.EntityManager;

/** Data access for the {@code umgebung_*} tables. */
@ApplicationScoped
class AreaRepository {

    private final EntityManager entityManager;

    AreaRepository(EntityManager entityManager) {
        this.entityManager = entityManager;
    }

    /** {@code null} until a run was started. */
    UmgebungPart find(AreaPart part) {
        return entityManager.find(UmgebungPart.class, part.key);
    }

    void add(UmgebungPart part) {
        entityManager.persist(part);
    }

    void clearTiles() {
        // no truncate: it would keep the kiosks waiting until the new ones are in
        entityManager.createNativeQuery("delete from umgebung_tile").executeUpdate();
    }

    void insertTiles(List<Tile> tiles, List<byte[]> data) {
        entityManager.createNativeQuery("insert into umgebung_tile (z, x, y, data)"
                + " select * from unnest(cast(:z as smallint[]), cast(:x as integer[]), cast(:y as integer[]),"
                + " cast(:data as bytea[]))")
                .setParameter("z", tiles.stream().map(Tile::z).toArray(Integer[]::new))
                .setParameter("x", tiles.stream().map(Tile::x).toArray(Integer[]::new))
                .setParameter("y", tiles.stream().map(Tile::y).toArray(Integer[]::new))
                .setParameter("data", data.toArray(byte[][]::new))
                .executeUpdate();
    }
}
