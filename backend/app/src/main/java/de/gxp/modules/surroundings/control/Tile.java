package de.gxp.modules.surroundings.control;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** A map tile, counted from the north-west as in every web map. */
record Tile(int z, int x, int y) {

    private static final Pattern NAME = Pattern.compile("(\\d{1,2})-(\\d{1,8})-(\\d{1,8})");

    /** The tile that {@code z-x-y} names, or {@code null}. */
    static Tile named(String name) {
        Matcher numbers = NAME.matcher(name);
        return !numbers.matches() ? null : new Tile(Integer.parseInt(numbers.group(1)),
                Integer.parseInt(numbers.group(2)), Integer.parseInt(numbers.group(3)));
    }

    /** Its number in a PMTiles archive: along the Hilbert curve of its zoom, after all lower zooms. */
    long id() {
        long id = ((1L << 2 * z) - 1) / 3;
        int column = x;
        int row = y;
        for (int side = 1 << z >> 1; side > 0; side >>= 1) {
            boolean east = (column & side) != 0;
            boolean south = (row & side) != 0;
            id += (long) side * side * (south ? east ? 2 : 1 : east ? 3 : 0);
            column &= side - 1;
            row &= side - 1;
            if (!south) {
                if (east) {
                    column = side - 1 - column;
                    row = side - 1 - row;
                }
                int swapped = column;
                column = row;
                row = swapped;
            }
        }
        return id;
    }
}
