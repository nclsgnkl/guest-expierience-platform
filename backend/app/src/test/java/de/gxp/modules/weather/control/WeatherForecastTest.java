package de.gxp.modules.weather.control;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.greaterThanOrEqualTo;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.logging.LogRecord;

import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.LogSweep;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.MenuFixtures;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import io.restassured.path.json.JsonPath;
import io.restassured.response.ValidatableResponse;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** The forecast from the source to the kiosk, against a fake source. */
@QuarkusTest
@TestProfile(WeatherModuleTest.FakeSource.class)
class WeatherForecastTest {

    private static final String MANAGER = "/api/manager/modules/weather";
    private static final String SECTION = "/api/guest/modules/weather/data";
    private static final String WIDGET = "/api/guest/widgets/weather/forecast/data";

    @Inject
    EntityManager entityManager;

    @Inject
    ForecastLoader loader;

    @ConfigProperty(name = "gxp.weather.stations-url")
    String url;

    private final Instant hour = Instant.now().truncatedTo(ChronoUnit.HOURS);
    private FakeWeatherServer server;
    private String token;
    private String deviceToken;
    private long auditMark;

    @BeforeEach
    void seed() throws IOException {
        WeatherTables.clear(entityManager, loader);
        server = new FakeWeatherServer(URI.create(url).getPort());
        server.serveForecast(new MosmixFixture(hour, hour, 240).kmz(), "\"v1\"");
        token = ManagerFixtures.login();
        auditMark = ((Number) entityManager.createNativeQuery("select coalesce(max(id), 0) from audit_entry")
                .getSingleResult()).longValue();
        long roomId = ((Number) entityManager.createNativeQuery("select id from room where code = '1'")
                .getSingleResult()).longValue();
        deviceToken = DeviceFixtures.seedDevice(entityManager, roomId, "Forecast-Kiosk");
        MenuFixtures.enableWeather(entityManager);
        sql("insert into widget_config (sort_index, module_key, widget_key) values (0, 'weather', 'forecast')");
    }

    @AfterEach
    void cleanUp() {
        server.close();
        WeatherTables.clear(entityManager, loader);
        DeviceFixtures.deleteDevice(entityManager, deviceToken);
        sql("delete from widget_config");
        sql("delete from module_content");
        sql("delete from audit_entry where id > " + auditMark);
        MenuFixtures.resetPropertyConfig(entityManager);
    }

    private void sql(String statement) {
        QuarkusTransaction.requiringNew()
                .run(() -> entityManager.createNativeQuery(statement).executeUpdate());
    }

    private void store(String station) {
        given().header("Authorization", "Bearer " + token).contentType("application/json")
                .body(Map.of("place", "Pentling", "station", Map.of("id", station, "name", "REGENSBURG",
                        "lat", 49.0333, "lon", 12.1, "elevation", 365)))
                .when().put(MANAGER).then().statusCode(200);
    }

    private ValidatableResponse status() {
        return given().header("Authorization", "Bearer " + token).when().get(MANAGER + "/forecast")
                .then().statusCode(200);
    }

    private ValidatableResponse guest(String path) {
        return given().header("Authorization", "Bearer " + deviceToken).when().get(path).then();
    }

    @Test
    void storingTheStationLoadsWhatSectionAndWidgetShow() {
        guest(SECTION).statusCode(404);
        guest(WIDGET).statusCode(404);
        status().body("loading", equalTo(false)).body("issuedAt", nullValue()).body("checkedAt", nullValue())
                .body("error", nullValue());

        store("10776");
        WeatherTables.awaitIdle(loader);

        JsonPath section = guest(SECTION).statusCode(200)
                .body("loading", equalTo(false))
                .body("timeZone", equalTo("Europe/Berlin"))
                .body("serverTime", notNullValue())
                .body("sun[0].sunrise", notNullValue())
                .body("sun.size()", greaterThanOrEqualTo(10))
                .extract().jsonPath();
        assertEquals(hour, Instant.parse(section.getString("issuedAt")));
        ZoneId zone = ZoneId.of("Europe/Berlin");
        // of the answer's day: midnight may have passed since the test began
        Instant midnight = Instant.parse(section.getString("serverTime")).atZone(zone).toLocalDate()
                .atStartOfDay(zone).toInstant();
        int first = (int) Duration.between(midnight, hour).toHours();
        int now = Math.max(first, 0);
        assertEquals(midnight, Instant.parse(section.getString("hours[0].time")));
        assertEquals(midnight.plus(Duration.ofHours(now)),
                Instant.parse(section.getString("hours[" + now + "].time")));
        assertEquals(first + 240, section.getList("hours").size());
        assertEquals(5f, section.getFloat("hours[" + now + "].temperature"));
        assertEquals("rain", section.getString("hours[" + now + "].condition"));
        assertEquals(80, section.getInt("hours[" + now + "].precipitation"));
        assertEquals(18f, section.getFloat("hours[" + now + "].wind"));
        assertEquals(36f, section.getFloat("hours[" + now + "].gust"));

        JsonPath widget = guest(WIDGET).statusCode(200).extract().jsonPath();
        for (String part : List.of("loading", "issuedAt", "timeZone", "hours", "sun")) {
            assertEquals((Object) section.get(part), widget.get(part), part);
        }
        status().body("issuedAt", notNullValue()).body("checkedAt", notNullValue()).body("error", nullValue());
        assertEquals(1, server.forecastRequests.size());
    }

    @Test
    void theModuleOffersItsWidgetWithoutSettings() {
        given().header("Authorization", "Bearer " + token).when().get("/api/manager/home-catalogue")
                .then().statusCode(200)
                .body("widgets.find { it.module == 'weather' }.widget", equalTo("forecast"))
                .body("widgets.find { it.module == 'weather' }.title.de", equalTo("Wetter heute"))
                .body("widgets.find { it.module == 'weather' }.title.en", equalTo("Weather today"));
    }

    @Test
    void theSectionTakesNoFilter() {
        store("10776");

        guest(SECTION + "?filter=station:10776").statusCode(400).body("code", equalTo("validation-failed"));
    }

    @Test
    void whileTheFirstForecastIsLoadedTheAnswerSaysSoAtOnce() throws InterruptedException {
        CountDownLatch asked = new CountDownLatch(1);
        CountDownLatch answer = new CountDownLatch(1);
        server.handleForecast(exchange -> {
            asked.countDown();
            try {
                answer.await(20, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            exchange.sendResponseHeaders(503, -1);
            exchange.close();
        });
        store("10776");
        assertTrue(asked.await(10, TimeUnit.SECONDS));

        guest(SECTION).statusCode(200).body("loading", equalTo(true)).body("hours", nullValue());
        guest(WIDGET).statusCode(200).body("loading", equalTo(true));
        status().body("loading", equalTo(true));

        answer.countDown();
        WeatherTables.awaitIdle(loader);
        guest(SECTION).statusCode(200).body("loading", equalTo(false)).body("hours", nullValue());
        status().body("error", equalTo("download-failed"));
        assertEquals(1, server.forecastRequests.size());
    }

    @Test
    void theOldForecastServesOnThroughARestartAndAnErrorUntilItIs48HoursOld() {
        store("10776");
        WeatherTables.awaitIdle(loader);
        // as after a restart: only the table is left
        loader.forget();
        server.failForecast(500);
        sql("update weather_forecast set checked_at = now() - interval '61 minutes'");

        guest(SECTION).statusCode(200).body("loading", equalTo(false)).body("hours", notNullValue());
        WeatherTables.awaitIdle(loader);
        guest(SECTION).statusCode(200).body("hours", notNullValue());
        status().body("error", equalTo("download-failed")).body("issuedAt", notNullValue());

        sql("update weather_forecast set issued_at = now() - interval '49 hours'");
        guest(SECTION).statusCode(200).body("loading", equalTo(false))
                .body("hours", nullValue()).body("sun", nullValue()).body("issuedAt", nullValue());
        assertEquals(2, server.forecastRequests.size());
    }

    @Test
    void anotherStationNeverShowsTheForecastOfTheLast() {
        store("10776");
        WeatherTables.awaitIdle(loader);
        server.failForecast(404);

        store("K2100");
        guest(SECTION).statusCode(200).body("hours", nullValue());
        WeatherTables.awaitIdle(loader);

        guest(SECTION).statusCode(200).body("hours", nullValue());
        status().body("error", equalTo("station-unknown")).body("issuedAt", nullValue());
    }

    @Test
    void whatAnotherReleaseStoredIsLoadedAnew() {
        store("10776");
        WeatherTables.awaitIdle(loader);
        loader.forget();
        sql("update weather_forecast set hours = '{\"other\": 1}'");

        guest(SECTION).statusCode(200);
        WeatherTables.awaitIdle(loader);

        guest(SECTION).statusCode(200).body("hours", notNullValue());
    }

    @Test
    void failuresAreLoggedWithoutAddressStationOrAnswer() {
        server.serveForecast("<html>Wartungsarbeiten</html>".getBytes(), "\"v1\"");
        LogSweep logs = new LogSweep();
        logs.start();
        try {
            store("10776");
            WeatherTables.awaitIdle(loader);
        } finally {
            logs.stop();
        }

        assertFalse(logs.records().isEmpty(), "the failed load is logged");
        for (LogRecord record : logs.records()) {
            String text = record.getMessage() + Arrays.toString(record.getParameters()) + record.getThrown();
            for (String trace : new String[] { "10776", "127.0.0.1", "Wartung", "Pentling" }) {
                assertFalse(text.contains(trace), text);
            }
        }
    }
}
