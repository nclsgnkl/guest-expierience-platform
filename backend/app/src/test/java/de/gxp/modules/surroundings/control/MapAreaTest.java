package de.gxp.modules.surroundings.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.HashSet;
import java.util.List;
import java.util.Set;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class MapAreaTest {

    private static final int MAX = MapImport.Limits.DEFAULT.tiles();

    @Test
    void tellsPositionsApartOnlyByATenthOfADegree() {
        assertEquals(MapArea.around(51.7501, 10.8499), MapArea.around(51.8499, 10.7501));
        assertNotEquals(MapArea.around(51.74, 10.8), MapArea.around(51.76, 10.8));
        assertEquals(MapArea.around(-0.04, 0.04), MapArea.around(0.04, -0.04));
    }

    /** What the guest is promised, from the corners of the rounded cell too. */
    @ParameterizedTest
    @CsvSource({ "51.7501, 10.7501", "51.8499, 10.8499", "0.0499, -0.0499", "-54.8499, -68.2501", "69.6501, 18.9501",
            "78.2499, 15.6499", "-17.0, 179.9999" })
    void reachesAsFarAsPromised(double lat, double lon) throws LoadException {
        Set<Tile> tiles = new HashSet<>(MapArea.around(lat, lon).tiles(MAX));

        for (int degrees = 0; degrees < 360; degrees += 5) {
            assertTrue(tiles.contains(tileAt(15, lat, lon, 25, degrees)), "15 at " + degrees);
            assertTrue(tiles.contains(tileAt(13, lat, lon, 50, degrees)), "13 at " + degrees);
            assertTrue(tiles.contains(tileAt(8, lat, lon, 250, degrees)), "8 at " + degrees);
        }
    }

    private static Tile tileAt(int z, double lat, double lon, double km, double bearing) {
        double way = km / 6371.0;
        double from = Math.toRadians(lat);
        double to = Math.asin(Math.sin(from) * Math.cos(way)
                + Math.cos(from) * Math.sin(way) * Math.cos(Math.toRadians(bearing)));
        double turned = Math.atan2(Math.sin(Math.toRadians(bearing)) * Math.sin(way) * Math.cos(from),
                Math.cos(way) - Math.sin(from) * Math.sin(to));
        double east = (lon + Math.toDegrees(turned) + 540) % 360;
        double down = (1 - Math.log(Math.tan(to) + 1 / Math.cos(to)) / Math.PI) / 2;
        return new Tile(z, (int) (east / 360 * (1 << z)), (int) (down * (1 << z)));
    }

    @Test
    void takesEveryTileOnceAndNoMoreThanNeeded() throws LoadException {
        List<Tile> tiles = MapArea.around(51.8, 10.8).tiles(MAX);

        assertEquals(tiles.size(), new HashSet<>(tiles).size());
        assertTrue(tiles.size() > 9_000 && tiles.size() < 13_000, "tiles: " + tiles.size());
    }

    @Test
    void refusesAnAreaOfTooManyTiles() {
        MapArea arctic = MapArea.around(84.7, 0);
        assertEquals(LoadException.TOO_LARGE, assertThrows(LoadException.class, () -> arctic.tiles(MAX)).code);
    }

    @ParameterizedTest
    @CsvSource({ "90.1, 0", "0, -180.1", "NaN, 0", "0, Infinity" })
    void refusesWhatIsNoPosition(double lat, double lon) {
        assertThrows(IllegalArgumentException.class, () -> MapArea.around(lat, lon));
    }
}
