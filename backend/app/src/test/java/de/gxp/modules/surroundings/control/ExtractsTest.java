package de.gxp.modules.surroundings.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.util.List;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import com.fasterxml.jackson.databind.ObjectMapper;

/** A made-up country at 50 degrees north: west and east meet at 10 degrees east, a town lies in the west. */
class ExtractsTest {

    private static final String COUNTRY = region("country", "continent", 0, 45, 20, 55);
    private static final String WEST = region("west", "country", 5, 48, 10.1, 52);
    private static final String EAST = region("east", "country", 9.9, 48, 15, 52);
    private static final String TOWN = region("town", "country", 6.9, 49.9, 7.1, 50.1);
    private static final String NEIGHBOUR = region("neighbour", "continent", 5, 52, 15, 54);
    private static final String ALL_TOGETHER = region("together", "continent", 4, 44, 21, 56);
    private static final String CONTINENT = region("continent", null, -20, 30, 40, 70);

    static String region(String id, String parent, double west, double south, double east, double north) {
        return ("{\"properties\":{\"id\":\"%s\",\"parent\":%s,\"urls\":{\"pbf\":\"%s\"}},\"geometry\":"
                + "{\"type\":\"MultiPolygon\",\"coordinates\":[[[[%4$s,%5$s],[%6$s,%5$s],[%6$s,%7$s],[%4$s,%7$s],"
                + "[%4$s,%5$s]]]]}}").formatted(id, parent == null ? "null" : '"' + parent + '"', id, west, south,
                        east, north);
    }

    static String list(String... regions) {
        return Stream.of(regions).collect(Collectors.joining(",", "{\"features\":[", "]}"));
    }

    private static List<String> covering(double lat, double lon, String list) throws Exception {
        return Extracts.covering(MapArea.around(lat, lon), new ObjectMapper().readTree(list)).stream().sorted()
                .toList();
    }

    @ParameterizedTest(name = "{0}, {1}: {2}")
    @CsvSource({
            "50, 8, west",
            // the town alone does not reach far enough, and the west has it too
            "50, 7, west",
            "50, 10, east west",
            "51.9, 7, neighbour west",
            "51.9, 10, east neighbour west",
            // the west ends at the sea, which only the whole country and larger ones have
            "50, 5, west",
    })
    void takesTheSmallestThatCoverTheArea(double lat, double lon, String expected) throws Exception {
        assertEquals(List.of(expected.split(" ")), covering(lat, lon,
                list(CONTINENT, ALL_TOGETHER, COUNTRY, WEST, EAST, TOWN, NEIGHBOUR)));
    }

    @Test
    void whereThePartsLeaveAGapTheWholeIsTaken() throws Exception {
        assertEquals(List.of("country"), covering(47, 17, list(CONTINENT, COUNTRY, WEST, EAST)));
    }

    @ParameterizedTest
    @ValueSource(strings = { "{}", "[]", "7", "{\"features\":[{}]}", "{\"features\":{\"a\":7}}" })
    void aListWithoutRegionsIsRefused(String list) {
        assertEquals(LoadException.INVALID, assertThrows(LoadException.class, () -> covering(50, 8, list)).code);
    }

    @Test
    void anAreaNobodyOffersIsRefused() {
        assertEquals(LoadException.INVALID,
                assertThrows(LoadException.class, () -> covering(-50, 8, list(WEST, EAST))).code);
    }
}
