package de.gxp.modules.weather.control;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.URI;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;
import java.util.logging.LogRecord;
import java.util.stream.Stream;

import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;

import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.LogSweep;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.MenuFixtures;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;
import io.restassured.response.ValidatableResponse;
import io.restassured.specification.RequestSpecification;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** The manager's station search and content, against a fake source. */
@QuarkusTest
@TestProfile(WeatherModuleTest.FakeSource.class)
class WeatherModuleTest {

    public static class FakeSource implements QuarkusTestProfile {
        @Override
        public Map<String, String> getConfigOverrides() {
            try (ServerSocket free = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
                String source = "http://127.0.0.1:" + free.getLocalPort();
                return Map.of("gxp.weather.stations-url", source + "/stations.cfg",
                        "gxp.weather.forecast-url", source + "/forecast/{station}.kmz");
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
        }
    }

    private static final String PATH = "/api/manager/modules/weather";
    private static final String GUEST = "menu.items.find { it.key == 'weather' }.module";

    @Inject
    EntityManager entityManager;

    @Inject
    StationCatalogue catalogue;

    @Inject
    ForecastLoader loader;

    @ConfigProperty(name = "gxp.weather.stations-url")
    String url;

    private FakeWeatherServer server;
    private String token;
    private String deviceToken;
    private long auditMark;

    @BeforeEach
    void seed() throws IOException {
        catalogue.forget();
        server = new FakeWeatherServer(URI.create(url).getPort());
        token = ManagerFixtures.login();
        auditMark = ((Number) entityManager.createNativeQuery("select coalesce(max(id), 0) from audit_entry")
                .getSingleResult()).longValue();
        long roomId = ((Number) entityManager.createNativeQuery("select id from room where code = '1'")
                .getSingleResult()).longValue();
        deviceToken = DeviceFixtures.seedDevice(entityManager, roomId, "Weather-Kiosk");
        MenuFixtures.enableWeather(entityManager);
    }

    @AfterEach
    void cleanUp() {
        server.close();
        WeatherTables.clear(entityManager, loader);
        catalogue.forget();
        DeviceFixtures.deleteDevice(entityManager, deviceToken);
        sql("delete from module_content");
        sql("delete from audit_entry where id > " + auditMark);
        MenuFixtures.resetPropertyConfig(entityManager);
    }

    private void sql(String statement) {
        QuarkusTransaction.requiringNew()
                .run(() -> entityManager.createNativeQuery(statement).executeUpdate());
    }

    private RequestSpecification admin() {
        return given().header("Authorization", "Bearer " + token);
    }

    private ValidatableResponse search(Map<String, ?> parameters) {
        return admin().queryParams(parameters).when().get(PATH + "/stations").then();
    }

    private ValidatableResponse put(Object body) {
        return admin().contentType("application/json").body(body).when().put(PATH).then();
    }

    private ValidatableResponse guest() {
        return given().header("Authorization", "Bearer " + deviceToken)
                .when().get("/api/guest/content").then().statusCode(200);
    }

    private static Map<String, Object> station() {
        return new HashMap<>(Map.of("id", "10776", "name", "REGENSBURG", "lat", 49.0333, "lon", 12.1,
                "elevation", 365));
    }

    private static Map<String, Object> stationWith(String field, Object value) {
        Map<String, Object> station = station();
        station.put(field, value);
        return station;
    }

    @Test
    void aStationFoundByNameIsStoredAsReceivedAndGuestsReadOnlyThePlace() {
        admin().when().get(PATH).then().statusCode(200).body("station", nullValue()).body("place", nullValue());
        guest().body(GUEST, nullValue());

        Map<String, Object> hit = search(Map.of("query", "regensburg")).statusCode(200)
                .body("$", hasSize(1))
                .body("[0].distance", nullValue())
                .extract().path("[0].station");
        put(Map.of("station", hit, "place", " Pentling ")).statusCode(200).body("place", equalTo("Pentling"));

        admin().when().get(PATH).then().statusCode(200)
                .body("station", equalTo(hit))
                .body("station.id", equalTo("10776"))
                .body("station.lat", equalTo(49.0333f))
                .body("station.lon", equalTo(12.1f))
                .body("station.elevation", equalTo(365));
        guest().body(GUEST, equalTo(Map.of("place", "Pentling")));

        put(Map.of()).statusCode(200);
        guest().body(GUEST, nullValue());
    }

    @Test
    void coordinatesFindTheNearestAndAreNeitherSentStoredNorLogged() {
        LogSweep logs = new LogSweep();
        logs.start();
        try {
            Map<String, Object> hit = search(Map.of("lat", "49.012345", "lon", "12.054321")).statusCode(200)
                    .body("$", hasSize(10))
                    .body("[0].station.id", equalTo("10776"))
                    .body("[0].distance", equalTo(4))
                    .extract().path("[0]");
            // a client that sends the distance along does not get it stored: it circles the property
            Map<String, Object> station = new HashMap<>((Map<String, Object>) hit.get("station"));
            station.put("distance", hit.get("distance"));
            put(Map.of("station", station, "place", "Pentling")).statusCode(200);

            server.fail(500);
            catalogue.forget();
            search(Map.of("lat", "49.012345", "lon", "12.054321")).statusCode(503);
            search(Map.of("lat", "49.012345")).statusCode(400);
            search(Map.of("lat", "49.012345", "lon", "1200.054321")).statusCode(400);
        } finally {
            logs.stop();
        }

        assertFalse(logs.records().isEmpty(), "the failed load is logged");
        for (LogRecord record : logs.records()) {
            assertUntraced(record.getMessage() + Arrays.toString(record.getParameters()) + record.getThrown());
        }
        assertEquals(2, server.requests.size());
        server.requests.forEach(WeatherModuleTest::assertUntraced);
        server.forecastRequests.forEach(WeatherModuleTest::assertUntraced);
        assertUntraced((String) entityManager.createNativeQuery("select string_agg(content::text, ' ')"
                + " from module_content").getSingleResult());
        assertUntraced((String) entityManager.createNativeQuery("select coalesce(string_agg(a::text, ' '), '')"
                + " from audit_entry a where id > " + auditMark).getSingleResult());
    }

    private static void assertUntraced(String text) {
        for (String trace : new String[] { "012345", "054321", "distance" }) {
            assertFalse(text.contains(trace), text);
        }
    }

    static Stream<Arguments> incompleteSearches() {
        return Stream.of(
                Arguments.of("nothing", Map.of()),
                Arguments.of("half the coordinates", Map.of("lon", 12)),
                Arguments.of("both ways at once", Map.of("query", "regensburg", "lat", 49, "lon", 12)),
                Arguments.of("a blank name", Map.of("query", "   ")),
                Arguments.of("a single letter", Map.of("query", " m ")),
                Arguments.of("off the map", Map.of("lat", 91, "lon", 12)),
                Arguments.of("no number", Map.of("lat", "NaN", "lon", 12)));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("incompleteSearches")
    void aSearchNeedsANameOrCoordinates(String name, Map<String, ?> parameters) {
        search(parameters).statusCode(400).body("code", equalTo("validation-failed"));
        assertEquals(0, server.requests.size());
    }

    @Test
    void withoutTheSourceTheSearchSaysSoAndTheContentCanStillBeStored() {
        server.close();

        search(Map.of("query", "regensburg")).statusCode(503)
                .body("code", equalTo("weather-stations-unavailable"));
        put(Map.of("station", station(), "place", "Pentling")).statusCode(200);
    }

    @ParameterizedTest
    @ValueSource(strings = { "../10776", "10/76", "10..6", "..", "10776\n", "10 76", "1%2F6", "10?76", "g369", "10",
            "107761", "" })
    void anIdThatCouldBendAnAddressIsRefused(String id) {
        put(Map.of("station", stationWith("id", id), "place", "Pentling")).statusCode(400)
                .body("code", equalTo("validation-failed"));
        admin().when().get(PATH).then().statusCode(200).body("station", nullValue());
    }

    static Stream<Arguments> unusableContents() {
        Map<String, Object> withoutLat = station();
        withoutLat.remove("lat");
        return Stream.of(
                Arguments.of("no place", Map.of("station", station()), "validation-failed"),
                Arguments.of("no station", Map.of("place", "Pentling"), "validation-failed"),
                Arguments.of("a blank place", Map.of("station", station(), "place", "  "), "validation-failed"),
                Arguments.of("a long place", Map.of("station", station(), "place", "x".repeat(61)),
                        "validation-failed"),
                Arguments.of("two lines", Map.of("station", station(), "place", "Pent\nling"), "invalid-text"),
                Arguments.of("U+0000", Map.of("station", station(), "place", "Pent\0ling"), "invalid-text"),
                Arguments.of("U+0000 in the station", Map.of("station", stationWith("name", "A\0"), "place", "P"),
                        "invalid-text"),
                Arguments.of("no latitude", Map.of("station", withoutLat, "place", "P"), "validation-failed"),
                Arguments.of("off the map", Map.of("station", stationWith("lon", 181), "place", "P"),
                        "validation-failed"));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("unusableContents")
    void halfOrBrokenContentIsRefusedAndLeavesTheStoredOne(String name, Map<String, ?> content, String code) {
        put(Map.of("station", station(), "place", "Pentling")).statusCode(200);

        put(content).statusCode(400).body("code", equalTo(code));

        admin().when().get(PATH).then().body("place", equalTo("Pentling"));
    }

    @Test
    void theEntryShipsDisabledBehindTheOthers() {
        admin().when().get("/api/manager/menu/catalogue").then().statusCode(200)
                .body("find { it.key == 'weather' }.defaultIcon", equalTo("phosphorCloudSun"))
                .body("find { it.key == 'weather' }.route", equalTo("/weather"))
                .body("find { it.key == 'weather' }.defaultSortIndex", equalTo(7))
                .body("find { it.key == 'weather' }.label", equalTo(Map.of("de", "Wetter", "en", "Weather")));

        MenuFixtures.resetPropertyConfig(entityManager);
        guest().body("menu.items.key", not(hasItem("weather")));
    }

    @Test
    void aKioskIsRefused() {
        given().header("Authorization", "Bearer " + deviceToken).when().get(PATH).then().statusCode(403);
        given().header("Authorization", "Bearer " + deviceToken).when().get(PATH + "/stations?query=regensburg")
                .then().statusCode(403);
    }
}
