package de.gxp.modules.transit.control;

import java.io.IOException;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import de.gxp.api.model.TransitStopDto;

/**
 * The stops of a feed: reading {@code stops.txt}, the stop search, and finding a
 * stored stop again. A stop is
 * stored by name and position only, because ids change from build to build.
 * A station with its platforms, and equal names close together, are one stop.
 */
final class GtfsStops {

    /** @param distance metres to the region, {@code null} without a known region */
    record Hit(String name, double lat, double lon, Integer distance) {
    }

    private static final int MAX_HITS = 10;
    /** Far more rows than the hits can come from, and few enough to hold. */
    private static final int MAX_ROWS = 2_000;
    private static final int MAX_NAME_LENGTH = 200;
    private static final double SAME_STOP_METRES = 500;
    private static final double METRES_PER_DEGREE = 111_195;

    private static final Pattern MARKS = Pattern.compile("\\p{M}+");
    private static final Pattern SEPARATORS = Pattern.compile("[^\\p{L}\\p{N}]+");

    /** A stop or station; entrances and other nodes are never read. */
    record Row(String id, String name, double lat, double lon, boolean station, String parent,
            String platform) {

        boolean located() {
            return !Double.isNaN(lat) && !Double.isNaN(lon);
        }
    }

    record Position(double lat, double lon) {
    }

    interface Visitor {
        void visit(Row row) throws GtfsException;
    }

    /** Stops that can be gone through more than once. */
    interface Rows {
        void scan(Visitor visitor) throws IOException;
    }

    /** The stops the search looks in. */
    interface StopIndex {

        /**
         * At most {@code max} of those whose normalised name, with a space at
         * either end, holds every part: the nearest to {@code near}, without it
         * the best name matches.
         */
        List<Row> containing(List<String> parts, Position near, int max);

        List<Row> byIds(Set<String> ids);
    }

    private GtfsStops() {
    }

    /**
     * At most 10 stops whose name holds every word of the query; nearest to the
     * region first, else best name match first. The region lies at the median of
     * the stops named after it.
     */
    static List<Hit> search(StopIndex index, String query, String region) {
        String wanted = normalise(query);
        if (wanted.isEmpty()) {
            return List.of();
        }
        Position centre = region == null ? null : centre(index, normalise(region));
        List<Row> matches = index.containing(List.of(wanted.split(" ")), centre, MAX_ROWS);

        Set<String> parentIds = new HashSet<>();
        matches.stream().map(Row::parent).filter(parent -> !parent.isEmpty()).forEach(parentIds::add);
        Map<String, Row> parents = new HashMap<>();
        index.byIds(parentIds).forEach(row -> parents.put(row.id(), row));

        Map<String, Row> stations = new LinkedHashMap<>();
        for (Row match : matches) {
            Row station = parents.getOrDefault(match.parent(), match);
            stations.put(station.id(), station);
        }
        List<Row> ordered = new ArrayList<>(stations.values());
        // the same anchor on every build: stations first
        ordered.sort(Comparator.comparing((Row row) -> !row.station()).thenComparing(Row::id));

        Map<String, List<Row>> anchors = new LinkedHashMap<>();
        for (Row row : ordered) {
            if (!row.located() || row.name().length() > MAX_NAME_LENGTH) {
                continue;
            }
            List<Row> sameName = anchors.computeIfAbsent(normalise(row.name()), name -> new ArrayList<>());
            if (sameName.stream().noneMatch(
                    anchor -> metres(anchor.lat(), anchor.lon(), row.lat(), row.lon()) <= SAME_STOP_METRES)) {
                sameName.add(row);
            }
        }

        Comparator<Hit> byName = Comparator
                .comparing((Hit hit) -> !normalise(hit.name()).equals(wanted))
                .thenComparing(hit -> !normalise(hit.name()).startsWith(wanted))
                .thenComparingInt(hit -> hit.name().length())
                .thenComparing(Hit::name);
        return anchors.values().stream()
                .flatMap(List::stream)
                .map(row -> new Hit(row.name(), row.lat(), row.lon(),
                        centre == null ? null
                                : (int) Math.round(metres(centre.lat(), centre.lon(), row.lat(), row.lon()))))
                .sorted(centre == null ? byName : Comparator.comparing(Hit::distance).thenComparing(byName))
                .limit(MAX_HITS)
                .toList();
    }

    /** The median position of the stops named after the place; {@code null} without one. */
    private static Position centre(StopIndex index, String place) {
        if (place.isEmpty()) {
            return null;
        }
        List<Double> lats = new ArrayList<>();
        List<Double> lons = new ArrayList<>();
        for (Row row : index.containing(List.of(" " + place + " "), null, MAX_ROWS)) {
            if (row.located()) {
                lats.add(row.lat());
                lons.add(row.lon());
            }
        }
        return lats.isEmpty() ? null : new Position(median(lats), median(lons));
    }

    /**
     * The ids each stored stop has in this feed, in their order; empty where the
     * feed no longer knows the stop.
     */
    static List<Set<String>> resolve(GtfsZip zip, List<TransitStopDto> stored) throws IOException {
        return resolve(visitor -> scan(zip, visitor), stored, zip.limits().stops());
    }

    /** @param max platforms a stop may have */
    static List<Set<String>> resolve(Rows rows, List<TransitStopDto> stored, int max) throws IOException {
        List<String> wanted = stored.stream().map(stop -> normalise(stop.getName())).toList();
        List<Set<String>> named = stored.stream().<Set<String>>map(stop -> new HashSet<>()).toList();
        List<Set<String>> stations = stored.stream().<Set<String>>map(stop -> new HashSet<>()).toList();
        rows.scan(row -> {
            if (!row.located()) {
                return;
            }
            String name = normalise(row.name());
            for (int i = 0; i < stored.size(); i++) {
                TransitStopDto stop = stored.get(i);
                if (name.equals(wanted.get(i))
                        && metres(stop.getLat(), stop.getLon(), row.lat(), row.lon()) <= SAME_STOP_METRES) {
                    named.get(i).add(row.id());
                    stations.get(i).add(row.parent().isEmpty() ? row.id() : row.parent());
                }
            }
        });
        List<Set<String>> ids = named.stream().<Set<String>>map(HashSet::new).toList();
        if (ids.stream().allMatch(Set::isEmpty)) {
            return ids;
        }
        rows.scan(row -> {
            for (int i = 0; i < stored.size(); i++) {
                if (stations.get(i).contains(row.id()) || stations.get(i).contains(row.parent())) {
                    ids.get(i).add(row.id());
                }
                if (ids.get(i).size() > max) {
                    throw new GtfsException("too many platforms at the stop");
                }
            }
        });
        return ids;
    }

    /** Whether two stored stops would be found as one: equal names close together. */
    static boolean same(TransitStopDto stop, TransitStopDto other) {
        return normalise(stop.getName()).equals(normalise(other.getName()))
                && metres(stop.getLat(), stop.getLon(), other.getLat(), other.getLon()) <= SAME_STOP_METRES;
    }

    /** The same for two stops of a timetable; without a position of either, the name decides. */
    static boolean same(StopTimetable.Stop stop, StopTimetable.Stop other) {
        return normalise(stop.name()).equals(normalise(other.name()))
                && (Double.isNaN(stop.lat()) && Double.isNaN(other.lat())
                        || metres(stop.lat(), stop.lon(), other.lat(), other.lon()) <= SAME_STOP_METRES);
    }

    /** The given stops. */
    static Map<String, StopTimetable.Stop> describe(GtfsZip zip, Set<String> ids) throws IOException {
        Map<String, StopTimetable.Stop> stops = new HashMap<>();
        scan(zip, row -> {
            if (ids.contains(row.id())) {
                stops.put(row.id(), new StopTimetable.Stop(row.name(), row.platform(), row.lat(), row.lon(),
                        row.parent()));
            }
        });
        return stops;
    }

    static void scan(GtfsZip zip, Visitor visitor) throws IOException {
        try (Csv csv = zip.table("stops.txt")) {
            int id = csv.require("stop_id");
            int name = csv.require("stop_name");
            int lat = csv.require("stop_lat");
            int lon = csv.require("stop_lon");
            int type = csv.column("location_type");
            int parent = csv.column("parent_station");
            int platform = csv.column("platform_code");
            while (csv.next()) {
                String kind = csv.get(type);
                boolean station = "1".equals(kind);
                if (!station && !kind.isEmpty() && !"0".equals(kind)) {
                    continue;
                }
                visitor.visit(new Row(csv.get(id), csv.get(name), degrees(csv.get(lat)), degrees(csv.get(lon)),
                        station, csv.get(parent), csv.get(platform)));
            }
        }
    }

    private static double degrees(String value) {
        return value.isEmpty() ? Double.NaN : Double.parseDouble(value);
    }

    /** Lower case, umlauts spelled out, accents and punctuation dropped. */
    static String normalise(String text) {
        String lower = text.toLowerCase(Locale.ROOT);
        // compose first, so that a decomposed umlaut is spelled out too
        String spelled = Normalizer.normalize(lower, Normalizer.Form.NFC)
                .replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss");
        String plain = MARKS.matcher(Normalizer.normalize(spelled, Normalizer.Form.NFD)).replaceAll("");
        return SEPARATORS.matcher(plain).replaceAll(" ").strip();
    }

    /** Flat-earth distance, good enough within a country. */
    private static double metres(double lat, double lon, double otherLat, double otherLon) {
        double north = lat - otherLat;
        double east = (lon - otherLon) * Math.cos(Math.toRadians((lat + otherLat) / 2));
        return Math.hypot(north, east) * METRES_PER_DEGREE;
    }

    private static double median(List<Double> values) {
        Collections.sort(values);
        return values.get(values.size() / 2);
    }
}
