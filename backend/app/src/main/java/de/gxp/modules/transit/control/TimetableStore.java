package de.gxp.modules.transit.control;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Path;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Consumer;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

import de.gxp.api.model.TransitStopDto;
import de.gxp.modules.transit.control.TransitRepository.Table;
import de.gxp.modules.transit.entity.TransitFeed;
import io.quarkus.narayana.jta.QuarkusTransaction;
import jakarta.enterprise.context.ApplicationScoped;

/**
 * What the box keeps of the feed, in the module's tables, and the timetable of
 * the configured stop in memory. Every method is its own transaction.
 */
@ApplicationScoped
class TimetableStore implements GtfsStops.StopIndex {

    private static final String STOP_MISSING = "stop-missing";

    private static final int BATCH = 5_000;
    /** Writing or reading a whole timetable can take longer than the default on a small box. */
    private static final int TIMEOUT_SECONDS = 15 * 60;

    /** The row of {@code transit_feed}; all {@code null} before the first load. */
    record State(Instant indexBuiltAt, String etag, String lastModified, Instant checkedAt, String error,
            String appliedStop, String timetableStop, Instant timetableBuiltAt, String revision) {
    }

    private record Held(String revision, String stopKey, StopTimetable timetable) {
    }

    private final TransitRepository repository;
    private final ObjectMapper mapper;
    private Held held;

    TimetableStore(TransitRepository repository, ObjectMapper mapper) {
        this.repository = repository;
        this.mapper = mapper;
    }

    /** Names a stop across builds, as it is stored in the content. */
    static String key(TransitStopDto stop) {
        return stop.getName() + "|" + stop.getLat() + "|" + stop.getLon();
    }

    State state() {
        return QuarkusTransaction.requiringNew().call(() -> {
            TransitFeed feed = repository.feed();
            return feed == null ? new State(null, null, null, null, null, null, null, null, null)
                    : new State(feed.indexBuiltAt, feed.etag, feed.lastModified, feed.checkedAt, feed.error,
                            feed.appliedStop, feed.timetableStop, feed.timetableBuiltAt, feed.revision);
        });
    }

    /** {@code null} unless the stored trips belong to this stop. Read once per revision. */
    synchronized StopTimetable timetable(State state, TransitStopDto stop) {
        String stopKey = key(stop);
        if (!stopKey.equals(state.timetableStop())) {
            return null;
        }
        if (held == null || !Objects.equals(held.revision(), state.revision()) || !held.stopKey().equals(stopKey)) {
            held = QuarkusTransaction.requiringNew().timeout(TIMEOUT_SECONDS).call(() -> load(stop));
        }
        return held.timetable();
    }

    @Override
    public List<GtfsStops.Row> containing(List<String> parts, GtfsStops.Position near, int max) {
        return QuarkusTransaction.requiringNew().call(() -> rows(repository.indexContaining(parts, near, max)));
    }

    @Override
    public List<GtfsStops.Row> byIds(Set<String> ids) {
        return ids.isEmpty() ? List.of()
                : QuarkusTransaction.requiringNew().call(() -> rows(repository.indexByIds(ids)));
    }

    /**
     * Takes over a new build in one transaction: readers see the old state or
     * the new. The stop search always gets the new stops; the trips are only
     * replaced when the build knows the stop.
     *
     * @param stop      {@code null} when none is configured
     * @param timetable empty when there is no stop or the build does not know it
     */
    void switchOver(Path archive, GtfsZip.Limits limits, Instant builtAt, String etag, String lastModified,
            TransitStopDto stop, Optional<StopTimetable> timetable) throws IOException {
        try {
            QuarkusTransaction.requiringNew().timeout(TIMEOUT_SECONDS).run(() -> {
                indexStops(archive, limits);
                TransitFeed feed = repository.theFeed();
                timetable.ifPresent(loaded -> {
                    replaceTrips(loaded);
                    feed.timetableStop = key(stop);
                    feed.timetableBuiltAt = builtAt;
                    feed.timeZone = loaded.timeZone();
                    feed.revision = UUID.randomUUID().toString();
                });
                feed.indexBuiltAt = builtAt;
                feed.etag = etag;
                feed.lastModified = lastModified;
                feed.checkedAt = Instant.now();
                feed.appliedStop = stop == null ? null : key(stop);
                feed.stopMissing = stop != null && timetable.isEmpty();
                feed.error = feed.stopMissing ? STOP_MISSING : null;
            });
        } catch (UncheckedIOException e) {
            throw e.getCause();
        }
    }

    /** The source has nothing newer. */
    void checked() {
        QuarkusTransaction.requiringNew().run(() -> {
            TransitFeed feed = repository.theFeed();
            feed.checkedAt = Instant.now();
            // the same build still does not know the stop
            feed.error = feed.stopMissing ? STOP_MISSING : null;
        });
    }

    void failed(String code) {
        QuarkusTransaction.requiringNew().run(() -> repository.theFeed().error = code);
    }

    /** Drops the trips; the stop search keeps its stops. */
    void removeTimetable() {
        QuarkusTransaction.requiringNew().run(() -> {
            TransitFeed feed = repository.feed();
            if (feed == null || feed.appliedStop == null && feed.timetableStop == null) {
                return;
            }
            clearTrips();
            feed.appliedStop = null;
            feed.timetableStop = null;
            feed.timetableBuiltAt = null;
            feed.timeZone = null;
            feed.revision = UUID.randomUUID().toString();
            if (feed.stopMissing) {
                feed.stopMissing = false;
                feed.error = null;
            }
        });
    }

    private Held load(TransitStopDto stop) {
        repository.repeatableRead();
        TransitFeed feed = repository.feed();
        String stopKey = key(stop);
        if (feed == null || !stopKey.equals(feed.timetableStop)) {
            return new Held(feed == null ? null : feed.revision, stopKey, null);
        }
        Map<String, StopTimetable.Stop> stops = new HashMap<>();
        List<GtfsStops.Row> rows = new ArrayList<>();
        for (Object result : repository.stops()) {
            Object[] column = (Object[]) result;
            String id = (String) column[0];
            String name = (String) column[1];
            String platform = (String) column[2];
            double lat = degrees(column[3]);
            double lon = degrees(column[4]);
            String parent = (String) column[5];
            stops.put(id, new StopTimetable.Stop(name, platform, lat, lon, parent));
            rows.add(new GtfsStops.Row(id, name, lat, lon, false, parent, platform));
        }
        Set<String> stopIds;
        try {
            stopIds = GtfsStops.resolve(visitor -> {
                for (GtfsStops.Row row : rows) {
                    visitor.visit(row);
                }
            }, stop.getName(), stop.getLat(), stop.getLon(), Integer.MAX_VALUE);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }

        Map<String, Set<Long>> added = new HashMap<>();
        Map<String, Set<Long>> removed = new HashMap<>();
        for (Object result : repository.serviceDates()) {
            Object[] column = (Object[]) result;
            ((Boolean) column[2] ? added : removed)
                    .computeIfAbsent((String) column[0], id -> new HashSet<>())
                    .add(((Number) column[1]).longValue());
        }
        List<StopTimetable.Service> services = new ArrayList<>();
        Map<String, Integer> serviceIndex = new HashMap<>();
        for (Object result : repository.services()) {
            Object[] column = (Object[]) result;
            String id = (String) column[0];
            serviceIndex.put(id, services.size());
            services.add(new StopTimetable.Service(id, ((Number) column[1]).intValue(),
                    column[2] == null ? 1 : ((Number) column[2]).longValue(),
                    column[3] == null ? 0 : ((Number) column[3]).longValue(),
                    added.getOrDefault(id, Set.of()), removed.getOrDefault(id, Set.of())));
        }

        List<StopTimetable.Trip> trips = new ArrayList<>();
        if (!stopIds.isEmpty()) {
            Map<String, List<StopTimetable.Call>> calls = new HashMap<>();
            Map<String, String> shared = new HashMap<>();
            for (Object result : repository.callsOfTripsCallingAt(stopIds)) {
                Object[] column = (Object[]) result;
                calls.computeIfAbsent((String) column[0], id -> new ArrayList<>()).add(new StopTimetable.Call(
                        ((Number) column[1]).intValue(),
                        shared.computeIfAbsent((String) column[2], id -> id),
                        seconds(column[3]),
                        seconds(column[4]),
                        (Boolean) column[5]));
            }
            for (Object result : repository.tripsCallingAt(stopIds)) {
                Object[] column = (Object[]) result;
                String id = (String) column[0];
                trips.add(new StopTimetable.Trip(id, (String) column[1], (String) column[2], (String) column[3],
                        serviceIndex.get((String) column[4]), calls.get(id)));
            }
        }
        return new Held(feed.revision, stopKey, new StopTimetable(stop.getName(), stop.getLat(), stop.getLon(),
                feed.timeZone, feed.timetableBuiltAt.getEpochSecond(), stopIds, stops, services, trips));
    }

    private void indexStops(Path archive, GtfsZip.Limits limits) {
        repository.clear(Table.STOP_INDEX);
        Batch batch = new Batch(Table.STOP_INDEX);
        try (GtfsZip zip = new GtfsZip(archive, limits)) {
            GtfsStops.scan(zip, row -> {
                // PostgreSQL cannot hold U+0000
                if ((row.id() + row.name() + row.parent()).indexOf('\0') >= 0) {
                    return;
                }
                batch.add(node -> {
                    node.put("stop_id", row.id());
                    node.put("name", row.name());
                    node.put("search", GtfsStops.normalise(row.name()));
                    putDegrees(node, "lat", row.lat());
                    putDegrees(node, "lon", row.lon());
                    node.put("station", row.station());
                    node.put("parent", row.parent());
                });
            });
            if (batch.total == 0) {
                throw new GtfsException("no stops");
            }
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        batch.flush();
    }

    private void clearTrips() {
        for (Table table : Table.values()) {
            if (table != Table.STOP_INDEX) {
                repository.clear(table);
            }
        }
    }

    private void replaceTrips(StopTimetable timetable) {
        clearTrips();

        Batch stops = new Batch(Table.STOP);
        timetable.stops().forEach((id, stop) -> stops.add(node -> {
            node.put("stop_id", id);
            node.put("name", stop.name());
            node.put("platform", stop.platform());
            putDegrees(node, "lat", stop.lat());
            putDegrees(node, "lon", stop.lon());
            node.put("parent", stop.parent());
        }));
        stops.flush();

        Batch services = new Batch(Table.SERVICE);
        Batch dates = new Batch(Table.SERVICE_DATE);
        for (StopTimetable.Service service : timetable.services()) {
            services.add(node -> {
                node.put("service_id", service.id());
                node.put("weekdays", service.weekdays());
                // an empty range stands for a service without a weekly pattern
                if (service.start() <= service.end()) {
                    node.put("start_date", date(service.start()));
                    node.put("end_date", date(service.end()));
                }
            });
            // removed first: of a day listed both ways, that one counts
            service.removed().forEach(day -> dates.add(node -> serviceDate(node, service.id(), day, false)));
            service.added().forEach(day -> dates.add(node -> serviceDate(node, service.id(), day, true)));
        }
        services.flush();
        dates.flush();

        Batch routes = new Batch(Table.ROUTE);
        Batch trips = new Batch(Table.TRIP);
        Batch calls = new Batch(Table.STOP_TIME);
        Set<String> routeIds = new HashSet<>();
        for (StopTimetable.Trip trip : timetable.trips()) {
            if (routeIds.add(trip.routeId())) {
                routes.add(node -> {
                    node.put("route_id", trip.routeId());
                    node.put("line", trip.line());
                    node.put("mode", trip.mode());
                });
            }
            trips.add(node -> {
                node.put("trip_id", trip.id());
                node.put("route_id", trip.routeId());
                node.put("service_id", timetable.services().get(trip.service()).id());
            });
            for (StopTimetable.Call call : trip.calls()) {
                calls.add(node -> {
                    node.put("trip_id", trip.id());
                    node.put("stop_sequence", call.sequence());
                    node.put("stop_id", call.stopId());
                    if (call.arrival() >= 0) {
                        node.put("arrival", call.arrival());
                    }
                    if (call.departure() >= 0) {
                        node.put("departure", call.departure());
                    }
                    node.put("pickup", call.pickup());
                });
            }
        }
        routes.flush();
        trips.flush();
        calls.flush();
    }

    /** Rows of one table, inserted a few thousand at a time. */
    private final class Batch {

        private final Table table;
        private ArrayNode rows = mapper.createArrayNode();
        private long total;

        Batch(Table table) {
            this.table = table;
        }

        void add(Consumer<ObjectNode> row) {
            row.accept(rows.addObject());
            total++;
            if (rows.size() == BATCH) {
                flush();
            }
        }

        void flush() {
            if (!rows.isEmpty()) {
                repository.insert(table, rows.toString());
                rows = mapper.createArrayNode();
            }
        }
    }

    private static void serviceDate(ObjectNode node, String serviceId, long day, boolean added) {
        node.put("service_id", serviceId);
        node.put("date", date(day));
        node.put("added", added);
    }

    private static String date(long epochDay) {
        return LocalDate.EPOCH.plus(epochDay, ChronoUnit.DAYS).toString();
    }

    private static void putDegrees(ObjectNode node, String field, double value) {
        if (Double.isFinite(value)) {
            node.put(field, value);
        }
    }

    private static double degrees(Object value) {
        return value == null ? Double.NaN : ((Number) value).doubleValue();
    }

    private static int seconds(Object value) {
        return value == null ? -1 : ((Number) value).intValue();
    }

    private static List<GtfsStops.Row> rows(List<?> results) {
        List<GtfsStops.Row> rows = new ArrayList<>(results.size());
        for (Object result : results) {
            Object[] column = (Object[]) result;
            rows.add(new GtfsStops.Row((String) column[0], (String) column[1], degrees(column[2]), degrees(column[3]),
                    (Boolean) column[4], (String) column[5], ""));
        }
        return rows;
    }
}
