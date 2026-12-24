package de.gxp.modules.weather.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.charset.StandardCharsets;
import java.util.List;

import org.junit.jupiter.api.Test;

class StationsTest {

    private static final List<Stations.Station> STATIONS = Stations.parse(FakeWeatherServer.stations());

    private static Stations.Station station(String id) {
        return STATIONS.stream().filter(station -> station.id().equals(id)).findFirst().orElseThrow();
    }

    private static List<String> named(String query) {
        return Stations.named(STATIONS, query).stream().map(hit -> hit.station().id()).toList();
    }

    @Test
    void readsEveryRowAndNoHead() {
        assertEquals(17, STATIONS.size());
        Stations.Station regensburg = station("10776");
        assertEquals("REGENSBURG", regensburg.name());
        assertEquals(365, regensburg.elevation());
    }

    @Test
    void coordinatesAreDegreesAndMinutes() {
        assertEquals(49.0333, station("10776").lat());
        assertEquals(12.1, station("10776").lon());
        // -0.31: the sign must survive the zero
        assertEquals(-0.5167, station("03275").lon());
        assertEquals(-0.9, station("84008").lat());
        assertEquals(-89.6, station("84008").lon());
        // 41.60
        assertEquals(42.0, station("37531").lat());
    }

    @Test
    void anIdIsRightAligned() {
        assertEquals("SCHWABMUENCHEN", station("G369").name());
    }

    @Test
    void leavesOutWhatIsNoStation() {
        String rows = """
                <html><body>Wartungsarbeiten</body></html>
                      LFRK CAEN                  49.11   -0.27    67
                ../.. ---- BAD ID                49.11   -0.27    67
                a0123 ---- SMALL LETTER          49.11   -0.27    67
                10001 ----                       49.11   -0.27    67
                10002 ---- NO NUMBER             --.--   -0.27    67
                10003 ---- OFF THE MAP           91.11   -0.27    67
                """;
        assertEquals(List.of(), Stations.parse(rows.getBytes(StandardCharsets.ISO_8859_1)));
    }

    @Test
    void anUmlautFindsItsSpellingAndTheBestMatchComesFirst() {
        // MUENCHEN-FL., MUENCHEN STADT, then those that only hold it
        assertEquals(List.of("10870", "10865", "10782", "N1201", "G369", "N0586", "P724"), named("München"));
        assertEquals(List.of("10865"), named(" stadt  MÜNCHEN "));
        // decomposed, as some keyboards send it
        assertEquals(named("München"), named("Mu\u0308nchen"));
    }

    @Test
    void realUmlautsAndAccentsAreFoundEitherWay() {
        assertEquals(List.of("F9513"), named("Weißenturm"));
        assertEquals(List.of("F9513"), named("weissenturm"));
        assertEquals(List.of("83652"), named("Ribeirão"));
        assertEquals(List.of("83652"), named("ribeirao preto"));
    }

    @Test
    void aNameTheSourceCutIsFoundByTheWholeOne() {
        // stored as GARMISCH-PARTENKIRCH
        assertEquals(List.of("P938"), named("Garmisch-Partenkirchen"));
        assertEquals(List.of("10963", "P938"), named("garmisch"));
    }

    @Test
    void whatNoNameHoldsFindsNothing() {
        assertEquals(List.of(), named("Atlantis"));
        assertEquals(List.of(), named("--"));
        assertNull(Stations.named(STATIONS, "regensburg").getFirst().kilometres());
    }

    @Test
    void theNearestComeFirstWithTheirDistance() {
        List<Stations.Hit> hits = Stations.nearest(STATIONS, 47.42, 10.985);

        assertEquals(10, hits.size());
        // Zugspitze and the plateau below it: the elevation tells them from the valley
        assertEquals(List.of("10961", "Z914", "P938", "10963"),
                hits.subList(0, 4).stream().map(hit -> hit.station().id()).toList());
        assertEquals(0, hits.getFirst().kilometres());
        for (int i = 1; i < hits.size(); i++) {
            assertTrue(hits.get(i - 1).kilometres() <= hits.get(i).kilometres());
        }
        // Regensburg to Munich
        assertEquals(104, Stations.nearest(List.of(station("10865")), 49.0333, 12.1).getFirst().kilometres(), 3);
    }

    @Test
    void theDateLineDoesNotSeparateNeighbours() {
        List<Stations.Station> across = List.of(new Stations.Station("AAA", "WEST", "west", 0, -179.9, 0));

        assertEquals(22, Stations.nearest(across, 0, 179.9).getFirst().kilometres());
    }
}
