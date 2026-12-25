package de.gxp.modulespi;

import java.util.List;

/**
 * One route in both directions as one picture.
 *
 * @param points in the order of a list from one end to the other. A stop that one
 *               direction serves twice is in it twice, as is the first of a ring at
 *               its end; whatever refers to it then means its first entry.
 * @param here   the place the route was asked for, as an index into {@code points}
 * @param legs   the connections of both directions, each once and only between points
 *               with a position
 * @param ends   where the directions begin and end, each once: one for a ring
 * @param varies whether so many trips go another way that it is worth saying
 */
public record OfferedRoute(List<Point> points, int here, List<Leg> legs, List<Integer> ends, boolean varies) {

    /**
     * @param lat  {@code null} without a position, like {@code lon}
     * @param only the name of the end the only direction that stops here goes to;
     *             {@code null} when both do and at that end itself, except for a ring.
     *             When the route is known in one direction only, just the point at
     *             {@code here} says so.
     */
    public record Point(String name, Double lat, Double lon, String only) {
    }

    /** Between two entries of {@code points}. */
    public record Leg(int from, int to) {
    }
}
