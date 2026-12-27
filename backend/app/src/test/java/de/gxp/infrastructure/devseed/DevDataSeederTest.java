package de.gxp.infrastructure.devseed;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.junit.jupiter.api.Test;

import de.gxp.infrastructure.testsupport.ManagerFixtures;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/**
 * The {@code %dev} seed, exercised under a dev-config-profile
 * augmentation (the only build in which the {@code @IfBuildProfile("dev")}
 * bean exists at all; the plain {@code %test} suite proves the inverse —
 * {@code MigrationTest} keeps asserting zero devices there).
 *
 * <p>The profile points Dev Services at its own database name so this
 * instance's seed can never leak into the suite's shared {@code %test}
 * database.
 */
@QuarkusTest
@TestProfile(DevDataSeederTest.DevSeedProfile.class)
class DevDataSeederTest {

    public static class DevSeedProfile implements QuarkusTestProfile {
        @Override
        public String getConfigProfile() {
            return "dev";
        }

        @Override
        public Map<String, String> getConfigOverrides() {
            Map<String, String> overrides = new java.util.HashMap<>();
            // Fresh dev DB → the FirstUserSeeder needs a first-start password.
            overrides.put("gxp.admin.password", "dev-seed-test-password-1");
            // Never the real feeds, which are the dev defaults.
            overrides.put("gxp.transit.static-url", "http://127.0.0.1:1/latest.zip");
            overrides.put("gxp.transit.realtime-url", "http://127.0.0.1:1/realtime.pb");
            overrides.put("gxp.weather.stations-url", "http://127.0.0.1:1/stations.cfg");
            overrides.put("gxp.weather.forecast-url", "http://127.0.0.1:1/{station}.kmz");
            overrides.put("gxp.surroundings.builds-url", "http://127.0.0.1:1/builds.json");
            overrides.put("gxp.surroundings.map-url", "http://127.0.0.1:1/");
            String mainUrl = System.getProperty("quarkus.datasource.jdbc.url");
            if (mainUrl == null) {
                // Dev Services box: own database name keeps the %test DB seedless.
                overrides.put("quarkus.datasource.devservices.db-name", "gxp_devseed");
            } else {
                // Explicit throwaway-Postgres run (this repo's documented CI
                // workaround for a sudo-only Docker socket): same server,
                // dedicated database — create `gxp_devseed` alongside the main
                // test database before running the suite.
                overrides.put("quarkus.datasource.jdbc.url",
                        mainUrl.substring(0, mainUrl.lastIndexOf('/') + 1) + "gxp_devseed");
            }
            return overrides;
        }
    }

    @Inject
    DevDataSeeder seeder;

    @Inject
    EntityManager entityManager;

    private static final String PROPERTY_SCOPE_ENABLED =
            "select count(*) from menu_item_config where room_id is null and enabled = true";

    @Test
    void seedsExactlyOneAuthenticatingDeviceAndTheExampleContent() {
        assertEquals(1L, scalar("select count(*) from device"),
                "the dev seed must create exactly one device");

        given().header("Authorization", "Bearer " + DevDataSeeder.DEV_DEVICE_TOKEN)
                .when().get("/api/guest/content")
                .then().statusCode(200)
                .body("occupancy", equalTo("OCCUPIED"))
                .body("guestDisplayName", equalTo("Anna & Tom"))
                .body("property.brand.primary", equalTo("#f45aa8"))
                .body("property.brand.primaryDeep", equalTo("#cc49af"))
                .body("property.brand.secondary", equalTo("#8a5cf6"))
                // the release catalogue with wlan, transit and weather switched on:
                // enough for the sidebar to overflow in dev
                .body("menu.items", hasSize(8))
                .body("standby.headline.de", equalTo("Meine Unterkunft"));

        given().header("Authorization", "Bearer " + DevDataSeeder.DEV_DEVICE_TOKEN)
                .when().get("/api/guest/content")
                .then().statusCode(200)
                .body("home.actionCards.title.de", contains("Gäste-WLAN", "Check-out"))
                .body("home.widgets.collect { it.module + '/' + it.widget }",
                        contains("weather/forecast", "transit/departures"))
                .body("home.headline.de", equalTo("Willkommen im Airbnb von Anna & Tom!"))
                .body("home.headline.en", equalTo("Welcome to Anna & Tom's Airbnb!"))
                .body("home.subtitle.de", equalTo("Schön, dass ihr da seid"));
    }

    @Test
    void storesThreeStopsTheManagerApiAccepts() {
        String token = ManagerFixtures.login(ManagerFixtures.USERNAME, "dev-seed-test-password-1");
        Map<String, Object> content = given().header("Authorization", "Bearer " + token)
                .when().get("/api/manager/modules/transit")
                .then().statusCode(200)
                .body("stops.name", contains("Pentling Ortsmitte", "Pentling Hölkeringer Straße",
                        "Pentling Ahornstraße"))
                .extract().path("$");

        given().header("Authorization", "Bearer " + token).contentType("application/json").body(content)
                .when().put("/api/manager/modules/transit")
                .then().statusCode(200);
    }

    /** GPath to the `info` catalogue item — by key, never by position. */
    private static final String INFO_MODULE = "menu.items.find { it.key == 'info' }.module";

    /**
     * Two facts together, because they are the same fact seen twice.
     * The {@code %dev} seed authors the check-out topic against the
     * {@code info} key, and its value is RESOLVED server-side per offered
     * language — so the check-out time it renders must be the very
     * time Home's check-out card renders, both read from the one stay.
     */
    @Test
    void seedsTheInfoModuleAndRendersOneStoredCheckOutTimeTwice() {
        var body = given().header("Authorization", "Bearer " + DevDataSeeder.DEV_DEVICE_TOKEN)
                .when().get("/api/guest/content")
                .then().statusCode(200)
                .extract().body().jsonPath();

        assertEquals("check-out", body.getString(INFO_MODULE + ".topics[0].id"), "check-out comes first");
        assertEquals(List.of("Anreise & Abreise", "Hausordnung", "Parken", "Müll & Recycling", "Notfall"),
                body.getList(INFO_MODULE + ".topics.title.de"));
        assertFalse(body.getList(INFO_MODULE + ".topics[0].links").isEmpty(), "a topic with links");

        String checkOutDe = body.getString(INFO_MODULE + ".topics[0].rows[0].value.de");
        String checkOutEn = body.getString(INFO_MODULE + ".topics[0].rows[0].value.en");
        assertFalse(checkOutDe.contains("{"), "an occupied room's module carries no raw template");
        assertFalse(checkOutEn.contains("{"), "an occupied room's module carries no raw template");
        assertFalse(checkOutEn.contains("Uhr"), "the English column carries no \"Uhr\"");

        Matcher time = Pattern.compile("\\d{1,2}:\\d{2}").matcher(checkOutDe);
        assertTrue(time.find(), "row 1 must render a resolved check-out time, not a placeholder");
        assertEquals("Bis " + time.group() + " Uhr am Abreisetag",
                body.getString("home.actionCards[1].description.de"),
                "the check-out time is stored ONCE, in the stay, and rendered twice");
    }

    /** The seed writes SQL, so nothing else holds its topics to the module's limits. */
    @Test
    void storesTopicsTheManagerApiAccepts() {
        String token = ManagerFixtures.login(ManagerFixtures.USERNAME, "dev-seed-test-password-1");
        Map<String, Object> content = given().header("Authorization", "Bearer " + token)
                .when().get("/api/manager/modules/info")
                .then().statusCode(200)
                .extract().path("$");
        given().header("Authorization", "Bearer " + token).contentType("application/json").body(content)
                .when().put("/api/manager/modules/info")
                .then().statusCode(200)
                .body("$", equalTo(content));
    }

    /** The seed writes SQL, so its content must still be what the module can read. */
    @Test
    void seedsWifiContentTheModuleServes() {
        given().header("Authorization", "Bearer " + DevDataSeeder.DEV_DEVICE_TOKEN)
                .when().get("/api/guest/content")
                .then().statusCode(200)
                .body("menu.items.find { it.key == 'wlan' }.module.ssid", equalTo("Gästehaus Meeresblick"))
                .body("menu.items.find { it.key == 'wlan' }.module.security", equalTo("WPA"))
                .body("menu.items.find { it.key == 'wlan' }.module.note.en",
                        equalTo("The router is in the hallway."));
    }

    @Test
    void seedsTheStopTheDepartureScreenShows() {
        given().header("Authorization", "Bearer " + DevDataSeeder.DEV_DEVICE_TOKEN)
                .when().get("/api/guest/content")
                .then().statusCode(200)
                .body("menu.items.find { it.key == 'transit' }.module.stops[0].name", equalTo("Pentling Ortsmitte"));

        given().header("Authorization", "Bearer " + DevDataSeeder.DEV_DEVICE_TOKEN)
                .when().get("/api/guest/modules/transit/data")
                .then().statusCode(200)
                .body("departures", hasSize(0));
    }

    @Test
    void storesAStationTheManagerApiAcceptsAndTheWeatherScreenShows() {
        String token = ManagerFixtures.login(ManagerFixtures.USERNAME, "dev-seed-test-password-1");
        Map<String, Object> content = given().header("Authorization", "Bearer " + token)
                .when().get("/api/manager/modules/weather")
                .then().statusCode(200)
                .body("station.id", equalTo("10776"))
                .extract().path("$");
        given().header("Authorization", "Bearer " + token).contentType("application/json").body(content)
                .when().put("/api/manager/modules/weather")
                .then().statusCode(200);

        given().header("Authorization", "Bearer " + DevDataSeeder.DEV_DEVICE_TOKEN)
                .when().get("/api/guest/content")
                .then().statusCode(200)
                .body("menu.items.find { it.key == 'weather' }.module.place", equalTo("Pentling"));
        given().header("Authorization", "Bearer " + DevDataSeeder.DEV_DEVICE_TOKEN)
                .when().get("/api/guest/widgets/weather/forecast/data")
                .then().statusCode(200)
                .body("timeZone", equalTo("Europe/Berlin"));
    }

    @Test
    void storesPlacesTheManagerApiAcceptsAndLoadsNoMapByItself() {
        String token = ManagerFixtures.login(ManagerFixtures.USERNAME, "dev-seed-test-password-1");
        Map<String, Object> content = given().header("Authorization", "Bearer " + token)
                .when().get("/api/manager/modules/surroundings")
                .then().statusCode(200)
                .extract().path("$");
        given().header("Authorization", "Bearer " + token).contentType("application/json").body(content)
                .when().put("/api/manager/modules/surroundings")
                .then().statusCode(200)
                .body("$", equalTo(content));
        given().header("Authorization", "Bearer " + token)
                .when().get("/api/manager/modules/surroundings/state")
                .then().statusCode(200)
                .body("map.state", equalTo("never-loaded"));

        given().header("Authorization", "Bearer " + DevDataSeeder.DEV_DEVICE_TOKEN)
                .when().get("/api/guest/modules/surroundings/data")
                .then().statusCode(200)
                .body("places", hasSize(12))
                .body("loadedAt", nullValue())
                .body("places.findAll { it.distance > 100000 }.name", contains("Berghütte Murmelruh"));
    }

    @Test
    void reseedingIsAFullNoOp() {
        long devices = scalar("select count(*) from device");
        long stays = scalar("select count(*) from stay");
        long cards = scalar("select count(*) from action_card_config");
        long widgets = scalar("select count(*) from widget_config");
        long moduleContents = scalar("select count(*) from module_content");
        long enabledConfigs = scalar(PROPERTY_SCOPE_ENABLED);

        // Arrange a developer turning one section off after the first seed.
        // Without it this case could not fail: enableEntry() is an
        // idempotent UPDATE … SET enabled = true, so the count below is
        // identical whether or not it ran. The row is chosen key-free via
        // min(id) — the assertion needs no particular key.
        long turnedOff = scalar("select min(id) from menu_item_config"
                + " where room_id is null and enabled = true");
        assertEquals(1, setEnabled(turnedOff, false),
                "the arrangement must turn exactly one property-scope row off");
        assertEquals(enabledConfigs - 1, scalar(PROPERTY_SCOPE_ENABLED),
                "the arrangement must be visible before re-seeding");
        try {
            QuarkusTransaction.requiringNew().run(seeder::seedIfMissing);

            assertEquals(devices, scalar("select count(*) from device"), "device seed must be idempotent");
            assertEquals(stays, scalar("select count(*) from stay"), "stay seed must be idempotent");
            assertEquals(cards, scalar("select count(*) from action_card_config"), "card seed must be idempotent");
            assertEquals(widgets, scalar("select count(*) from widget_config"), "widget seed must be idempotent");
            assertEquals(moduleContents, scalar("select count(*) from module_content"),
                    "module content seed must be idempotent");
            assertEquals(enabledConfigs - 1, scalar(PROPERTY_SCOPE_ENABLED),
                    "re-seeding must not re-enable what a developer turned off — the"
                            + " enablement sits inside the devDeviceExists()"
                            + " early return");
        } finally {
            // Restore the exact row, so the other case in this class still sees
            // the full %dev menu whichever order the two run in.
            setEnabled(turnedOff, true);
        }
    }

    /** Single numeric result of a native query. */
    private long scalar(String sql) {
        return ((Number) entityManager.createNativeQuery(sql).getSingleResult()).longValue();
    }

    private int setEnabled(long configId, boolean enabled) {
        return QuarkusTransaction.requiringNew().call(() -> entityManager
                .createNativeQuery("update menu_item_config set enabled = :enabled where id = :id")
                .setParameter("enabled", enabled)
                .setParameter("id", configId)
                .executeUpdate());
    }
}
