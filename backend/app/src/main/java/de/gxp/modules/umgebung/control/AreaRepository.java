package de.gxp.modules.umgebung.control;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Stream;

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

    boolean hasTiles() {
        return (boolean) entityManager.createNativeQuery("select exists (select from umgebung_tile)")
                .getSingleResult();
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

    /** @return empty as well when the map stored at that time was replaced since */
    Optional<byte[]> tile(Tile tile, Instant loadedAt) {
        return entityManager.createNativeQuery("select data from umgebung_tile where z = :z and x = :x and y = :y"
                + " and exists (select from umgebung_part where part = :part and loaded_at = :loadedAt)", byte[].class)
                .setParameter("z", tile.z()).setParameter("x", tile.x()).setParameter("y", tile.y())
                .setParameter("part", AreaPart.MAP.key).setParameter("loadedAt", loadedAt)
                .getResultStream().map(byte[].class::cast).findFirst();
    }

    void clearPlaces() {
        entityManager.createNativeQuery("delete from umgebung_place").executeUpdate();
    }

    void insertPlaces(List<KnownPlace> known) {
        List<Place> places = known.stream().map(KnownPlace::place).toList();
        entityManager.createNativeQuery("insert into umgebung_place"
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
        return known("id = any(cast(:values as text[]))", ids);
    }

    /** Those with one of the names, as the search compares them, each once; also what the loaded data lack. */
    List<KnownPlace> placesCalled(Collection<String> names) {
        return known("same_as is null and search = any(cast(:values as text[]))", names);
    }

    private List<KnownPlace> known(String condition, Collection<String> values) {
        return rows("select id, name, category, lat, lon, address, phone, cast(hours as text), gone, same_as"
                + " from umgebung_place where " + condition, values)
                .map(row -> new KnownPlace(new Place((String) row[0], (String) row[1],
                        PlaceCategory.ofKey((String) row[2]), (double) row[3], (double) row[4], (String) row[5],
                        (String) row[6], row[7] == null ? null : OpeningHours.ofJson((String) row[7])),
                        (boolean) row[8], (String) row[9]))
                .toList();
    }

    /** Where the places of the categories are, each once. */
    List<Spot> spots(Collection<String> categories) {
        return spots("category = any(cast(:values as text[]))", categories);
    }

    /** Where the places are that hold all the words in their names, each once. */
    List<Spot> spotsNamed(Collection<String> words) {
        return spots("search like all(cast(:values as text[]))", words.stream().map(word -> "%" + word + "%").toList());
    }

    private List<Spot> spots(String condition, Collection<String> values) {
        return rows("select id, category, lat, lon from umgebung_place where not gone and same_as is null and "
                + condition, values)
                .map(row -> new Spot((String) row[0], (String) row[1], (double) row[2], (double) row[3]))
                .toList();
    }

    private Stream<Object[]> rows(String query, Collection<String> values) {
        return entityManager.createNativeQuery(query, Object[].class)
                .setParameter("values", values.toArray(String[]::new)).getResultList().stream()
                .map(Object[].class::cast);
    }

    private static String[] texts(List<Place> places, Function<Place, String> value) {
        return places.stream().map(value).toArray(String[]::new);
    }
}
