package de.gxp.modules.transit.control;

import static de.gxp.modules.transit.control.GtfsFixture.LAT;
import static de.gxp.modules.transit.control.GtfsFixture.LON;
import static de.gxp.modules.transit.control.GtfsFixture.STOP;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class GtfsStopsTest {

    @TempDir
    Path directory;

    private GtfsZip open(GtfsFixture feed) throws IOException {
        return new GtfsZip(feed.zip(directory), GtfsZip.Limits.DEFAULT);
    }

    /** The feed's stops as the search gets them, without a database. */
    private static GtfsStops.StopIndex index(GtfsZip zip) throws IOException {
        List<GtfsStops.Row> rows = new ArrayList<>();
        GtfsStops.scan(zip, rows::add);
        return new GtfsStops.StopIndex() {
            @Override
            public List<GtfsStops.Row> containing(List<String> parts, GtfsStops.Position near, int max) {
                // unordered and unlimited: the order under a limit is the database's, see TransitModuleTest
                return rows.stream()
                        .filter(row -> parts.stream().allMatch((" " + GtfsStops.normalise(row.name()) + " ")::contains))
                        .toList();
            }

            @Override
            public List<GtfsStops.Row> byIds(Set<String> ids) {
                return rows.stream().filter(row -> ids.contains(row.id())).toList();
            }
        };
    }

    @Test
    void aStationWithItsPlatformsIsOneHitAndAFarNamesakeAnother() throws IOException {
        try (GtfsZip zip = open(GtfsFixture.feed())) {
            List<GtfsStops.Hit> hits = GtfsStops.search(index(zip), "markt musterdorf", null);

            assertEquals(List.of(new GtfsStops.Hit(STOP, 50.0, LON, null), new GtfsStops.Hit(STOP, LAT, LON, null)),
                    hits.stream().sorted((a, b) -> Double.compare(b.lat(), a.lat())).toList());
        }
    }

    @Test
    void umlautsMayBeSpelledOut() throws IOException {
        try (GtfsZip zip = open(GtfsFixture.feed())) {
            assertEquals("Müllerstraße", GtfsStops.search(index(zip), "muellerstrasse", null).get(0).name());
            assertEquals("Müllerstraße", GtfsStops.search(index(zip), "Müllerstr", null).get(0).name());
            assertTrue(GtfsStops.search(index(zip), "muellerstrasse markt", null).isEmpty());
        }
    }

    @Test
    void hitsNearTheRegionComeFirstWithTheirDistance() throws IOException {
        GtfsFixture feed = GtfsFixture.feed().rows("stops.txt",
                "h1,Nordheim Schule,50.0,12.0,0,,", "h2,Nordheim Kirche,50.001,12.0,0,,");
        try (GtfsZip zip = open(feed)) {
            List<GtfsStops.Hit> hits = GtfsStops.search(index(zip), "Markt", "Nordheim");

            assertEquals(50.0, hits.get(0).lat());
            assertTrue(hits.get(0).distance() < 200);
            assertTrue(hits.get(1).distance() > 100_000);
            assertNull(GtfsStops.search(index(zip), "Markt", "Nirgendwo").get(0).distance());
        }
    }

    @Test
    void findsAStoredStopAgainAfterItsIdsChanged() throws IOException {
        GtfsFixture renumbered = GtfsFixture.feed().table("stops.txt",
                "stop_id,stop_name,stop_lat,stop_lon,location_type,parent_station",
                "9,\"Musterdorf Markt\",49.001,12.0,1,",
                "91,Bussteig A,49.001,12.0,0,9",
                "7,\"Musterdorf, Markt\",49.003,12.0,0,",
                "5,\"Musterdorf, Markt\",49.2,12.0,0,");
        try (GtfsZip zip = open(renumbered)) {
            assertEquals(List.of(Set.of("9", "91", "7"), Set.of()), GtfsStops.resolve(zip,
                    List.of(GtfsFixture.stop(STOP, LAT, LON), GtfsFixture.stop(STOP, 48.0, LON))));
        }
    }
}
