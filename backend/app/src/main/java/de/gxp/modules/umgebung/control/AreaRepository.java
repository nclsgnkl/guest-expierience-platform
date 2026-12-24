package de.gxp.modules.umgebung.control;

import java.util.List;
import java.util.function.Function;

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

    void clearPlaces() {
        entityManager.createNativeQuery("delete from umgebung_place").executeUpdate();
    }

    void insertPlaces(List<Place> places) {
        entityManager.createNativeQuery("insert into umgebung_place"
                + " (id, name, search, category, lat, lon, address, phone, hours)"
                + " select id, name, search, category, lat, lon, address, phone, cast(hours as jsonb)"
                + " from unnest(cast(:id as text[]), cast(:name as text[]), cast(:search as text[]),"
                + " cast(:category as text[]), cast(:lat as float8[]), cast(:lon as float8[]),"
                + " cast(:address as text[]), cast(:phone as text[]), cast(:hours as text[]))"
                + " as place (id, name, search, category, lat, lon, address, phone, hours)")
                .setParameter("id", texts(places, Place::id))
                .setParameter("name", texts(places, Place::name))
                .setParameter("search", texts(places, place -> Place.searchable(place.name())))
                .setParameter("category", texts(places, place -> place.category().key))
                .setParameter("lat", places.stream().map(Place::lat).toArray(Double[]::new))
                .setParameter("lon", places.stream().map(Place::lon).toArray(Double[]::new))
                .setParameter("address", texts(places, Place::address))
                .setParameter("phone", texts(places, Place::phone))
                .setParameter("hours", texts(places, place -> place.hours() == null ? null : place.hours().json()))
                .executeUpdate();
    }

    private static String[] texts(List<Place> places, Function<Place, String> value) {
        return places.stream().map(value).toArray(String[]::new);
    }
}
