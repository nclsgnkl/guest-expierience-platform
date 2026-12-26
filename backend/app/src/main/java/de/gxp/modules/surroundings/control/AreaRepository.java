package de.gxp.modules.surroundings.control;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Stream;

import de.gxp.modules.surroundings.entity.SurroundingsPart;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.persistence.EntityManager;
import jakarta.persistence.Query;

/** Data access for the {@code surroundings_*} tables. */
@ApplicationScoped
class AreaRepository {

    private final EntityManager entityManager;

    AreaRepository(EntityManager entityManager) {
        this.entityManager = entityManager;
    }

    /** {@code null} until a run was started. */
    SurroundingsPart find(AreaPart part) {
        return entityManager.find(SurroundingsPart.class, part.key);
    }

    void add(SurroundingsPart part) {
        entityManager.persist(part);
    }

    void clearTiles() {
        // no truncate: it would keep the kiosks waiting until the new ones are in
        entityManager.createNativeQuery("delete from surroundings_tile").executeUpdate();
    }

    boolean hasTiles() {
        return (boolean) entityManager.createNativeQuery("select exists (select from surroundings_tile)")
                .getSingleResult();
    }

    void insertTiles(List<Tile> tiles, List<byte[]> data) {
        entityManager.createNativeQuery("insert into surroundings_tile (z, x, y, data)"
                + " select * from unnest(cast(:z as smallint[]), cast(:x as integer[]), cast(:y as integer[]),"
                + " cast(:data as bytea[]))")
                .setParameter("z", tiles.stream().map(Tile::z).toArray(Integer[]::new))
                .setParameter("x", tiles.stream().map(Tile::x).toArray(Integer[]::new))
                .setParameter("y", tiles.stream().map(Tile::y).toArray(Integer[]::new))
                .setParameter("data", data.toArray(byte[][]::new))
                .executeUpdate();
    }

    /** @return empty as well when the map stored at that time was replaced since */
    Optional<byte[]> tile(Tile tile, Instant loadedAt) {
        return entityManager.createNativeQuery("select data from surroundings_tile where z = :z and x = :x and y = :y"
                + " and exists (select from surroundings_part where part = :part and loaded_at = :loadedAt)",
                        byte[].class)
                .setParameter("z", tile.z()).setParameter("x", tile.x()).setParameter("y", tile.y())
                .setParameter("part", AreaPart.MAP.key).setParameter("loadedAt", loadedAt)
                .getResultStream().map(byte[].class::cast).findFirst();
    }

    /** Makes room for the ids. Of the others those stay that were not gone before; now they are. */
    void clearPlaces(Collection<String> ids) {
        entityManager.createNativeQuery("delete from surroundings_place where gone or id = any(cast(:ids as text[]))")
                .setParameter("ids", ids.toArray(String[]::new)).executeUpdate();
        entityManager.createNativeQuery("update surroundings_place set gone = true").executeUpdate();
    }

    void insertPlaces(List<KnownPlace> known) {
        List<Place> places = known.stream().map(KnownPlace::place).toList();
        entityManager.createNativeQuery("insert into surroundings_place"
                + " (id, name, search, category, lat, lon, address, phone, hours, gone, same_as)"
                + " select id, name, search, category, lat, lon, address, phone, cast(hours as jsonb), gone, same_as"
                + " from unnest(cast(:id as text[]), cast(:name as text[]), cast(:search as text[]),"
                + " cast(:category as text[]), cast(:lat as float8[]), cast(:lon as float8[]),"
                + " cast(:address as text[]), cast(:phone as text[]), cast(:hours as text[]),"
                + " cast(:gone as boolean[]), cast(:same as text[]))"
                + " as place (id, name, search, category, lat, lon, address, phone, hours, gone, same_as)")
                .setParameter("id", texts(places, Place::id))
                .setParameter("name", texts(places, Place::name))
                .setParameter("search", texts(places, place -> Place.searchable(place.name())))
                .setParameter("category", texts(places, place -> place.category().key))
                .setParameter("lat", places.stream().map(Place::lat).toArray(Double[]::new))
                .setParameter("lon", places.stream().map(Place::lon).toArray(Double[]::new))
                .setParameter("address", texts(places, Place::address))
                .setParameter("phone", texts(places, Place::phone))
                .setParameter("hours", texts(places, place -> place.hours() == null ? null : place.hours().json()))
                .setParameter("gone", known.stream().map(KnownPlace::gone).toArray(Boolean[]::new))
                .setParameter("same", known.stream().map(KnownPlace::sameAs).toArray(String[]::new))
                .executeUpdate();
    }

    /** Those of the ids that are stored. */
    List<KnownPlace> places(Collection<String> ids) {
        return rows(entityManager.createNativeQuery("select id, name, category, lat, lon, address, phone,"
                + " cast(hours as text), gone, same_as from surroundings_place where id = any(cast(:ids as text[]))",
                Object[].class)
                .setParameter("ids", ids.toArray(String[]::new)))
                .map(row -> new KnownPlace(new Place((String) row[0], (String) row[1],
                        PlaceCategory.ofKey((String) row[2]), (double) row[3], (double) row[4], (String) row[5],
                        (String) row[6], row[7] == null ? null : OpeningHours.ofJson((String) row[7])),
                        (boolean) row[8], (String) row[9]))
                .toList();
    }

    /**
     * Where the places are that the loaded data have, each once.
     *
     * @param words    all of them are in the name; none: any name
     * @param category {@code null} for any
     */
    List<Spot> spots(Collection<String> words, String category) {
        return rows(entityManager.createNativeQuery("select id, lat, lon from surroundings_place"
                + " where not gone and same_as is null and category = coalesce(cast(:category as text), category)"
                + " and search like all(cast(:words as text[]))", Object[].class)
                .setParameter("category", category)
                .setParameter("words", words.stream().map(word -> "%" + word + "%").toArray(String[]::new)))
                .map(row -> new Spot((String) row[0], (double) row[1], (double) row[2]))
                .toList();
    }

    private static Stream<Object[]> rows(Query query) {
        return ((List<?>) query.getResultList()).stream().map(Object[].class::cast);
    }

    private static String[] texts(List<Place> places, Function<Place, String> value) {
        return places.stream().map(value).toArray(String[]::new);
    }
}
