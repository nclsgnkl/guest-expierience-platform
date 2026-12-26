package de.gxp.modules.surroundings.control;

import java.util.ArrayList;
import java.util.List;

/**
 * What is loaded around the property. Its position is rounded to 0.1 degrees at
 * once, so that nothing built on the area can tell a source more than that. The
 * distances are 7 km longer than the guest sees, which the rounding may cost.
 */
record MapArea(int latTenths, int lonTenths) {

    /** @param lon from -180 to 180 */
    record Point(double lat, double lon) {
    }

    /** The deepest zoom loaded. */
    static final int MAX_ZOOM = 15;

    /** The poleward end of web maps. */
    private static final double MAX_LAT = 85.0511;
    /** The shortest a degree gets, so that the area never falls short. */
    private static final double KM_PER_DEGREE = 110.5;

    private static final double EARTH_KM = 6371;

    static MapArea around(double lat, double lon) {
        if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) {
            throw new IllegalArgumentException("not a position");
        }
        return new MapArea((int) Math.round(lat * 10), (int) Math.round(lon * 10));
    }

    /** Tells areas apart. */
    String key() {
        return latTenths + "/" + lonTenths;
    }

    /** Whether a place there belongs to the area: as far as the detailed map reaches. */
    boolean contains(double lat, double lon) {
        return km(lat, lon, latTenths / 10.0, lonTenths / 10.0) <= reachKm(MAX_ZOOM);
    }

    /** As the crow flies. */
    static double km(double lat, double lon, double otherLat, double otherLon) {
        double north = Math.toRadians(lat - otherLat);
        double east = Math.toRadians(lon - otherLon);
        double half = Math.pow(Math.sin(north / 2), 2) + Math.cos(Math.toRadians(lat))
                * Math.cos(Math.toRadians(otherLat)) * Math.pow(Math.sin(east / 2), 2);
        return 2 * EARTH_KM * Math.asin(Math.sqrt(Math.min(1, half)));
    }

    private static int reachKm(int zoom) {
        return zoom <= 8 ? 257 : zoom <= 13 ? 57 : 32;
    }

    /** Points all over what {@link #contains} takes in, 4 km apart; the centre comes first. */
    List<Point> samples() {
        List<Point> points = new ArrayList<>();
        points.add(new Point(latTenths / 10.0, lonTenths / 10.0));
        int steps = reachKm(MAX_ZOOM) / 4;
        for (int north = -steps; north <= steps; north++) {
            double lat = latTenths / 10.0 + north * 4 / KM_PER_DEGREE;
            if (Math.abs(lat) >= 90) {
                continue;
            }
            double step = 4 / (KM_PER_DEGREE * Math.cos(Math.toRadians(lat)));
            for (int east = -steps; east <= steps; east++) {
                double lon = lonTenths / 10.0 + east * step;
                if (contains(lat, lon)) {
                    points.add(new Point(lat, lon > 180 ? lon - 360 : lon < -180 ? lon + 360 : lon));
                }
            }
        }
        return points;
    }

    /**
     * @param max tiles at the most; towards the poles they get ever smaller
     */
    List<Tile> tiles(int max) throws LoadException {
        List<Tile> tiles = new ArrayList<>();
        for (int z = 0; z <= MAX_ZOOM; z++) {
            int side = 1 << z;
            double lat = latTenths / 10.0;
            double lon = lonTenths / 10.0;
            double high = reachKm(z) / KM_PER_DEGREE;
            // as wide as at the poleward edge, where a degree is shortest
            double edge = Math.min(MAX_LAT, Math.abs(lat) + high);
            double wide = high / Math.cos(Math.toRadians(edge));
            int north = row(lat + high, side);
            int south = row(lat - high, side);
            int west = (int) Math.floor((lon - wide + 180) / 360 * side);
            int east = (int) Math.floor((lon + wide + 180) / 360 * side);
            // past the date line it goes on from the other side, but never round to itself
            int columns = Math.min(side, east - west + 1);
            if (tiles.size() + (long) columns * (south - north + 1) > max) {
                throw new LoadException(LoadException.TOO_LARGE, "too many tiles");
            }
            for (int x = west; x < west + columns; x++) {
                for (int y = north; y <= south; y++) {
                    tiles.add(new Tile(z, Math.floorMod(x, side), y));
                }
            }
        }
        return tiles;
    }

    private static int row(double lat, int side) {
        double radians = Math.toRadians(Math.clamp(lat, -MAX_LAT, MAX_LAT));
        double down = (1 - Math.log(Math.tan(radians) + 1 / Math.cos(radians)) / Math.PI) / 2;
        return Math.clamp((long) Math.floor(down * side), 0, side - 1);
    }
}
