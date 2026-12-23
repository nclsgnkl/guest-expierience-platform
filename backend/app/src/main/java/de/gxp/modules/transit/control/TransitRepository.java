package de.gxp.modules.transit.control;

import java.util.Collection;
import java.util.List;

import de.gxp.modules.transit.entity.TransitFeed;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.persistence.EntityManager;
import jakarta.persistence.Query;

/** Data access for the {@code transit_*} tables. */
@ApplicationScoped
class TransitRepository {

    /** The tables of the imported trips. */
    enum Table {
        STOP("transit_stop"),
        ROUTE("transit_route"),
        SERVICE("transit_service"),
        SERVICE_DATE("transit_service_date"),
        TRIP("transit_trip"),
        STOP_TIME("transit_stop_time"),
        /** Every stop of the feed; not part of the trips. */
        STOP_INDEX("transit_stop_index");

        private final String table;

        Table(String table) {
            this.table = table;
        }
    }

    private static final String CALLING = "select trip_id from transit_stop_time where stop_id in (:ids)";

    private final EntityManager entityManager;

    TransitRepository(EntityManager entityManager) {
        this.entityManager = entityManager;
    }

    /** {@code null} until something was loaded or failed to load. */
    TransitFeed feed() {
        return entityManager.find(TransitFeed.class, TransitFeed.ID);
    }

    /** The one row, created when missing. */
    TransitFeed theFeed() {
        TransitFeed feed = feed();
        if (feed == null) {
            feed = new TransitFeed();
            entityManager.persist(feed);
        }
        return feed;
    }

    /** Makes all reads of the current transaction see one state; must be its first statement. */
    void repeatableRead() {
        entityManager.createNativeQuery("set transaction isolation level repeatable read").executeUpdate();
    }

    void clear(Table table) {
        entityManager.createNativeQuery("delete from " + table.table).executeUpdate();
    }

    /** @param rows a JSON array of objects keyed by column name; of equal keys the first stays */
    void insert(Table table, String rows) {
        entityManager.createNativeQuery("insert into " + table.table + " select * from jsonb_populate_recordset("
                + "cast(null as " + table.table + "), cast(:rows as jsonb)) on conflict do nothing")
                .setParameter("rows", rows)
                .executeUpdate();
    }

    /** {@code stop_id, name, lat, lon, station, parent} of the index stops whose name holds every word. */
    List<?> indexContaining(List<String> words) {
        StringBuilder sql = new StringBuilder(
                "select stop_id, name, lat, lon, station, parent from transit_stop_index where true");
        for (int i = 0; i < words.size(); i++) {
            sql.append(" and search like :w").append(i);
        }
        Query query = entityManager.createNativeQuery(sql.toString());
        for (int i = 0; i < words.size(); i++) {
            // the words are letters and digits only: nothing to escape
            query.setParameter("w" + i, "%" + words.get(i) + "%");
        }
        return query.getResultList();
    }

    List<?> indexByIds(Collection<String> ids) {
        return entityManager.createNativeQuery(
                "select stop_id, name, lat, lon, station, parent from transit_stop_index where stop_id in (:ids)")
                .setParameter("ids", ids)
                .getResultList();
    }

    /** {@code stop_id, name, platform, lat, lon, parent} of the stops of the imported trips. */
    List<?> stops() {
        return entityManager.createNativeQuery("select stop_id, name, platform, lat, lon, parent from transit_stop")
                .getResultList();
    }

    /** {@code trip_id, route_id, line, mode, service_id} of the trips calling at one of the stops. */
    List<?> tripsCallingAt(Collection<String> ids) {
        return entityManager.createNativeQuery("select t.trip_id, t.route_id, r.line, r.mode, t.service_id"
                + " from transit_trip t join transit_route r on r.route_id = t.route_id"
                + " where t.trip_id in (" + CALLING + ") order by t.trip_id")
                .setParameter("ids", ids)
                .getResultList();
    }

    /** {@code trip_id, stop_sequence, stop_id, arrival, departure, pickup} of those trips, in travel order. */
    List<?> callsOfTripsCallingAt(Collection<String> ids) {
        return entityManager.createNativeQuery("select trip_id, stop_sequence, stop_id, arrival, departure, pickup"
                + " from transit_stop_time where trip_id in (" + CALLING + ") order by trip_id, stop_sequence")
                .setParameter("ids", ids)
                .getResultList();
    }

    /** {@code service_id, weekdays, start_date, end_date}, dates as epoch days. */
    List<?> services() {
        return entityManager.createNativeQuery("select service_id, weekdays,"
                + " start_date - date '1970-01-01', end_date - date '1970-01-01' from transit_service")
                .getResultList();
    }

    /** {@code service_id, date, added}, the date as epoch day. */
    List<?> serviceDates() {
        return entityManager.createNativeQuery(
                "select service_id, date - date '1970-01-01', added from transit_service_date")
                .getResultList();
    }
}
