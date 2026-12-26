package de.gxp.modules.surroundings.control;

import java.util.ArrayList;
import java.util.BitSet;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import com.fasterxml.jackson.databind.JsonNode;

/** Finds the regions whose extracts together hold an area, in Geofabrik's list of all it offers. */
final class Extracts {

    private static final int MAX_REGIONS = 5_000;
    /**
     * A region holding this many others only sums them up (the Alps, South-East
     * Asia): never needed for places, but the only one to cover some of the sea.
     */
    private static final int SUMS_UP = 3;

    /** @param rings of all its polygons, each a flat list of longitude and latitude */
    private record Region(String id, String parent, String url, List<double[]> rings, double size) {

        /** Holes are rings too: what is inside an even number of them is outside. */
        boolean contains(MapArea.Point point) {
            boolean inside = false;
            for (double[] ring : rings) {
                for (int i = 0; i + 3 < ring.length; i += 2) {
                    double fromLat = ring[i + 1];
                    double toLat = ring[i + 3];
                    if (fromLat > point.lat() != toLat > point.lat() && point.lon() < (ring[i + 2] - ring[i])
                            * (point.lat() - fromLat) / (toLat - fromLat) + ring[i]) {
                        inside = !inside;
                    }
                }
            }
            return inside;
        }

        /** Of its largest ring. */
        MapArea.Point middle() {
            double[] largest = rings.stream().max(Comparator.comparingDouble(Extracts::size)).orElseThrow();
            double west = 180;
            double east = -180;
            double south = 90;
            double north = -90;
            for (int i = 0; i < largest.length; i += 2) {
                west = Math.min(west, largest[i]);
                east = Math.max(east, largest[i]);
                south = Math.min(south, largest[i + 1]);
                north = Math.max(north, largest[i + 1]);
            }
            return new MapArea.Point((south + north) / 2, (west + east) / 2);
        }
    }

    private Extracts() {
    }

    /**
     * Few and small ones; what no region covers is sea.
     *
     * @return their addresses as the list gives them
     */
    static List<String> covering(MapArea area, JsonNode list) throws LoadException {
        List<Region> regions = regions(list);
        List<MapArea.Point> points = area.samples();
        List<Region> candidates = candidates(regions, points.getFirst());

        List<BitSet> covered = new ArrayList<>();
        for (Region region : candidates) {
            BitSet held = new BitSet();
            for (int i = 0; i < points.size(); i++) {
                held.set(i, region.contains(points.get(i)));
            }
            covered.add(held);
        }
        // candidates come smallest first
        Set<Integer> chosen = new HashSet<>();
        for (int point = 0; point < points.size(); point++) {
            for (int region = 0; region < candidates.size(); region++) {
                if (covered.get(region).get(point)) {
                    chosen.add(region);
                    break;
                }
            }
        }
        if (chosen.isEmpty()) {
            throw LoadException.invalid("no extract of the area");
        }
        BitSet all = union(covered, chosen);
        for (int region = candidates.size() - 1; region >= 0; region--) {
            if (chosen.remove(region) && !union(covered, chosen).equals(all)) {
                chosen.add(region);
            }
        }
        return chosen.stream().sorted().map(region -> candidates.get(region).url()).toList();
    }

    private static BitSet union(List<BitSet> covered, Set<Integer> chosen) {
        BitSet union = new BitSet();
        chosen.forEach(region -> union.or(covered.get(region)));
        return union;
    }

    /** The regions that are not divided further, smallest first. */
    private static List<Region> candidates(List<Region> regions, MapArea.Point centre) {
        Set<String> divided = new HashSet<>();
        regions.forEach(region -> divided.add(region.parent()));
        List<Region> undivided = regions.stream().filter(region -> !divided.contains(region.id())).toList();
        List<MapArea.Point> middles = undivided.stream().map(Region::middle).toList();
        List<Region> candidates = new ArrayList<>();
        for (Region region : undivided) {
            int held = 0;
            for (int i = 0; i < middles.size() && held < SUMS_UP; i++) {
                if (undivided.get(i).size() < region.size() && region.contains(middles.get(i))) {
                    held++;
                }
            }
            if (held < SUMS_UP) {
                candidates.add(region);
            }
        }
        if (candidates.stream().noneMatch(region -> region.contains(centre))) {
            // its parts leave a gap here
            Optional<Region> around = regions.stream().filter(region -> region.contains(centre))
                    .min(Comparator.comparingDouble(Region::size));
            around.ifPresent(candidates::add);
        }
        candidates.sort(Comparator.comparingDouble(Region::size));
        return candidates;
    }

    private static List<Region> regions(JsonNode list) throws LoadException {
        List<Region> regions = new ArrayList<>();
        for (JsonNode feature : list.path("features")) {
            JsonNode properties = feature.path("properties");
            String url = properties.path("urls").path("pbf").asText();
            List<double[]> rings = rings(feature.path("geometry"));
            if (!url.isEmpty() && !rings.isEmpty()) {
                regions.add(new Region(properties.path("id").asText(), properties.path("parent").asText(""), url,
                        rings, rings.stream().mapToDouble(Extracts::size).sum()));
            }
        }
        if (regions.isEmpty() || regions.size() > MAX_REGIONS) {
            throw LoadException.invalid("unusable list of extracts");
        }
        return regions;
    }

    private static List<double[]> rings(JsonNode geometry) {
        List<double[]> rings = new ArrayList<>();
        if (geometry.path("type").asText().equals("MultiPolygon")) {
            geometry.path("coordinates").forEach(polygon -> polygon.forEach(ring -> add(ring, rings)));
        } else {
            geometry.path("coordinates").forEach(ring -> add(ring, rings));
        }
        return rings;
    }

    private static void add(JsonNode points, List<double[]> rings) {
        double[] ring = new double[points.size() * 2];
        int i = 0;
        for (JsonNode point : points) {
            ring[i++] = point.path(0).asDouble();
            ring[i++] = point.path(1).asDouble();
        }
        if (ring.length >= 8) {
            rings.add(ring);
        }
    }

    /** Only to compare. */
    private static double size(double[] ring) {
        double twice = 0;
        for (int i = 0; i + 3 < ring.length; i += 2) {
            twice += ring[i] * ring[i + 3] - ring[i + 2] * ring[i + 1];
        }
        return Math.abs(twice) * Math.cos(Math.toRadians(ring[1]));
    }
}
