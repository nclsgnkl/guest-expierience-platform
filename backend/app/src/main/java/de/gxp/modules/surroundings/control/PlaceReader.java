package de.gxp.modules.surroundings.control;

import java.io.IOException;
import java.nio.channels.FileChannel;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.LongStream;

/**
 * Finds the places of an area in one extract. A way only names its nodes and a
 * relation its members, and both stand behind them in the file: it is read three
 * times, from the relations down to the nodes, the only ones with a position.
 */
final class PlaceReader {

    /** Of all regions a box may load, some ten thousand ways and relations are places. */
    private static final int MAX_SHAPES = 1_000_000;
    private static final int MAX_POINTS = 6_000_000;
    /** Enough of an outline to find its middle. */
    private static final int POINTS_PER_WAY = 64;

    /** A place that lies where its nodes and ways do. */
    private record Shape(Place place, long[] nodes, long[] ways) {
    }

    private final PbfFile file;
    private final MapArea area;
    private final int max;
    private final Map<String, Place> places;

    private final List<Shape> shapes = new ArrayList<>();
    /** The nodes of the ways that relations are made of; {@code null} until found. */
    private final Map<Long, long[]> ways = new HashMap<>();
    private int points;

    private PlaceReader(PbfFile file, MapArea area, int max, Map<String, Place> places) {
        this.file = file;
        this.area = area;
        this.max = max;
        this.places = places;
    }

    /**
     * Adds what the extract has of the area; what is known from another one stays.
     *
     * @param max   places at the most
     * @param places by their ids
     */
    static void read(FileChannel extract, MapArea area, int max, Map<String, Place> places)
            throws LoadException, IOException, InterruptedException {
        new PlaceReader(new PbfFile(extract, PlaceCategory.KEYS), area, max, places).read();
    }

    private void read() throws LoadException, IOException, InterruptedException {
        file.read(PbfFile.Kind.RELATIONS, new Relations());
        file.read(PbfFile.Kind.WAYS, new Ways());
        Positions positions = new Positions(LongStream.concat(
                shapes.stream().flatMapToLong(shape -> Arrays.stream(shape.nodes())),
                ways.values().stream().filter(Objects::nonNull).flatMapToLong(Arrays::stream)).sorted().distinct().toArray());
        file.read(PbfFile.Kind.NODES, new Nodes(positions));
        for (Shape shape : shapes) {
            Box box = new Box();
            box.add(shape.nodes(), positions);
            for (long way : shape.ways()) {
                box.add(ways.get(way), positions);
            }
            if (!box.isEmpty() && area.contains(box.lat(), box.lon())) {
                add(shape.place().at(box.lat(), box.lon()));
            }
        }
    }

    private void add(Place place) throws LoadException {
        places.putIfAbsent(place.id(), place);
        if (places.size() > max) {
            throw new LoadException(LoadException.TOO_LARGE, "too many places");
        }
    }

    private void add(Shape shape) throws LoadException {
        shapes.add(shape);
        if (shapes.size() > MAX_SHAPES) {
            throw new LoadException(LoadException.TOO_LARGE, "too many shapes");
        }
        count(shape.nodes().length + shape.ways().length);
    }

    private void count(int more) throws LoadException {
        points += more;
        if (points > MAX_POINTS) {
            throw new LoadException(LoadException.TOO_LARGE, "too many points");
        }
    }

    private final class Relations implements PbfFile.Elements {

        @Override
        public void relation(long id, PbfFile.Tags tags, PbfFile.Members members) throws LoadException {
            Place place = tags.promising() ? Place.of("relation/" + id, tags.all()) : null;
            if (place == null) {
                return;
            }
            LongStream.Builder nodes = LongStream.builder();
            LongStream.Builder outline = LongStream.builder();
            for (int i = 0; i < members.ids.size; i++) {
                if (members.isNode(i)) {
                    nodes.add(members.ids.values[i]);
                } else if (members.isWay(i) && !members.role(i).equals("inner")) {
                    outline.add(members.ids.values[i]);
                    ways.put(members.ids.values[i], null);
                }
            }
            add(new Shape(place, nodes.build().toArray(), outline.build().toArray()));
        }
    }

    private final class Ways implements PbfFile.Elements {

        @Override
        public void way(long id, PbfFile.Tags tags, PbfFile.Longs nodes) throws LoadException {
            Place place = tags.promising() ? Place.of("way/" + id, tags.all()) : null;
            boolean needed = !ways.isEmpty() && ways.containsKey(id);
            if (place == null && !needed) {
                return;
            }
            long[] some = some(nodes);
            if (needed) {
                ways.put(id, some);
                count(some.length);
            }
            if (place != null) {
                add(new Shape(place, some, new long[0]));
            }
        }

        private static long[] some(PbfFile.Longs nodes) {
            if (nodes.size <= POINTS_PER_WAY) {
                return nodes.copy();
            }
            long[] some = new long[POINTS_PER_WAY];
            for (int i = 0; i < some.length; i++) {
                some[i] = nodes.values[(int) ((long) i * nodes.size / some.length)];
            }
            return some;
        }
    }

    private final class Nodes implements PbfFile.Elements {
        private final Positions positions;

        private Nodes(Positions positions) {
            this.positions = positions;
        }

        @Override
        public void node(long id, int lat, int lon, PbfFile.Tags tags) throws LoadException {
            positions.put(id, lat, lon);
            if (tags.promising() && area.contains(lat / 1e7, lon / 1e7)) {
                Place place = Place.of("node/" + id, tags.all());
                if (place != null) {
                    add(place.at(lat / 1e7, lon / 1e7));
                }
            }
        }
    }

    /** Where the wanted nodes lie. */
    private static final class Positions {
        private static final int UNKNOWN = Integer.MIN_VALUE;

        private final long[] ids;
        private final int[] lats;
        private final int[] lons;
        /** Files are sorted: the next node is mostly the next one wanted, or before it. */
        private int next;

        private Positions(long[] sortedIds) {
            ids = sortedIds;
            lats = new int[ids.length];
            lons = new int[ids.length];
            Arrays.fill(lats, UNKNOWN);
        }

        void put(long id, int lat, int lon) {
            if (next > 0 && ids[next - 1] >= id) {
                int found = Arrays.binarySearch(ids, id);
                next = found < 0 ? -found - 1 : found;
            }
            while (next < ids.length && ids[next] < id) {
                next++;
            }
            if (next < ids.length && ids[next] == id) {
                lats[next] = lat;
                lons[next] = lon;
            }
        }
    }

    /** Around everything added; its middle is where the place is shown. */
    private static final class Box {
        private int south = Integer.MAX_VALUE;
        private int north = Integer.MIN_VALUE;
        private int west = Integer.MAX_VALUE;
        private int east = Integer.MIN_VALUE;

        /** @param nodes {@code null}: of a way the extract lacks */
        void add(long[] nodes, Positions positions) {
            if (nodes == null) {
                return;
            }
            for (long node : nodes) {
                int found = Arrays.binarySearch(positions.ids, node);
                if (positions.lats[found] != Positions.UNKNOWN) {
                    south = Math.min(south, positions.lats[found]);
                    north = Math.max(north, positions.lats[found]);
                    west = Math.min(west, positions.lons[found]);
                    east = Math.max(east, positions.lons[found]);
                }
            }
        }

        boolean isEmpty() {
            return north < south;
        }

        double lat() {
            return ((long) south + north) / 2e7;
        }

        double lon() {
            return ((long) west + east) / 2e7;
        }
    }
}
