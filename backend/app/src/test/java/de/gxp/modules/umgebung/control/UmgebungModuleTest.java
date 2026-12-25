package de.gxp.modules.umgebung.control;

import static de.gxp.modules.umgebung.control.UmgebungTables.await;
import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.everyItem;
import static org.hamcrest.Matchers.hasEntry;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.matchesPattern;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.URI;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.logging.LogRecord;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;

import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.LogSweep;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;
import io.restassured.response.ValidatableResponse;
import io.restassured.specification.RequestSpecification;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** The manager's settings and what guests get of them and the map data, against a fake source. */
@QuarkusTest
@TestProfile(UmgebungModuleTest.FakeSource.class)
class UmgebungModuleTest {

    public static class FakeSource implements QuarkusTestProfile {
        @Override
        public Map<String, String> getConfigOverrides() {
            try (ServerSocket free = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
                String source = "http://127.0.0.1:" + free.getLocalPort();
                return Map.of("gxp.umgebung.builds-url", source + "/builds.json", "gxp.umgebung.map-url", source + "/",
                        "gxp.umgebung.extracts-url", source + "/index.json");
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
        }
    }

    private static final String PATH = "/api/manager/modules/umgebung";
    private static final String GUEST = "menu.items.find { it.key == 'umgebung' }.module";
    private static final double LAT = 50.012345;
    private static final double LON = 10.054321;
    private static final MapArea AREA = MapArea.around(LAT, LON);
    private static final OpeningHours HOURS = OpeningHours.parse("Mo-Sa 09:00-18:00");

    @Inject
    EntityManager entityManager;

    @Inject
    AreaStore store;

    @Inject
    AreaLoader loader;

    @Inject
    AreaUpdates updates;

    @ConfigProperty(name = "gxp.umgebung.builds-url")
    String url;

    private String token;
    private String deviceToken;
    private long roomId;
    private long auditMark;

    @BeforeEach
    void seed() {
        UmgebungTables.clear(entityManager);
        token = ManagerFixtures.login();
        auditMark = number("select coalesce(max(id), 0) from audit_entry");
        roomId = number("select id from room where code = '1'");
        deviceToken = DeviceFixtures.seedDevice(entityManager, roomId, "Umgebung-Kiosk");
    }

    @AfterEach
    void cleanUp() {
        sql("delete from module_content");
        sql("delete from asset where kind = 'PLACE'");
        await(() -> !loader.loading());
        updates.forget();
        UmgebungTables.clear(entityManager);
        DeviceFixtures.deleteDevice(entityManager, deviceToken);
        sql("delete from stay where room_id = " + roomId);
        sql("update property set timezone = 'Europe/Berlin'");
        sql("delete from audit_entry where id > " + auditMark);
    }

    private long number(String query) {
        return ((Number) entityManager.createNativeQuery(query).getSingleResult()).longValue();
    }

    private void sql(String statement) {
        QuarkusTransaction.requiringNew()
                .run(() -> entityManager.createNativeQuery(statement).executeUpdate());
    }

    private RequestSpecification admin() {
        return given().header("Authorization", "Bearer " + token);
    }

    private ValidatableResponse put(Object body) {
        return admin().contentType("application/json").body(body).when().put(PATH).then();
    }

    private ValidatableResponse get(String path) {
        return admin().when().get(PATH + path).then();
    }

    private ValidatableResponse view() {
        return given().header("Authorization", "Bearer " + deviceToken)
                .when().get("/api/guest/content").then().statusCode(200);
    }

    private ValidatableResponse live() {
        return given().header("Authorization", "Bearer " + deviceToken)
                .when().get("/api/guest/modules/umgebung/data").then();
    }

    /** Settings with a position that load nothing by themselves. */
    private static Map<String, Object> content(Object... more) {
        Map<String, Object> content = map(more);
        content.put("position", Map.of("lat", LAT, "lon", LON));
        content.putIfAbsent("automaticUpdates", false);
        return content;
    }

    private static Map<String, Object> map(Object... entries) {
        Map<String, Object> map = new HashMap<>();
        for (int i = 0; i < entries.length; i += 2) {
            map.put((String) entries[i], entries[i + 1]);
        }
        return map;
    }

    private static Map<String, Object> addition(String place, Object... extras) {
        return map("place", place, "extras", map(extras));
    }

    private static Map<String, Object> own(String name, Object... more) {
        Map<String, Object> own = map(more);
        own.putIfAbsent("name", name);
        own.putIfAbsent("category", "culture");
        own.putIfAbsent("lat", 48.1);
        own.putIfAbsent("lon", 11.6);
        return own;
    }

    private static Place place(String id, String name, PlaceCategory category, double kmNorth) {
        return new Place(id, name, category, LAT + kmNorth / 111.195, LON, "Markt 1", "030 12345", HOURS);
    }

    /** What the box would have loaded, keeping what the stored settings name. */
    private void loaded(Place... places) {
        loaded(Set.of(), places);
    }

    private void loaded(Set<String> kept, Place... places) {
        store.started(AreaPart.PLACES, AREA, false);
        store.replacePlaces(AREA, "test", List.of(places), () -> kept);
    }

    @Test
    void theDefaultsStandUntilSomethingIsStoredAndAPositionBringsTheSection() {
        get("").statusCode(200)
                .body("position", nullValue())
                .body("categories", contains("restaurants", "cafes", "sights", "nature", "shopping", "family"))
                .body("additions", hasSize(0)).body("automaticUpdates", equalTo(true));
        view().body(GUEST, nullValue());
        live().statusCode(404);

        put(Map.of("categories", List.of("bars"))).statusCode(200);
        view().body(GUEST, nullValue());

        put(content("categories", null)).statusCode(200).body("categories", hasSize(6));
        view().body(GUEST + ".position.lat", equalTo((float) LAT)).body(GUEST + ".categories", hasSize(6))
                .body(GUEST + ".mapVersion", nullValue());
        put(content("categories", List.of())).statusCode(200).body("categories", hasSize(0));
    }

    @Test
    void ownPlacesKeepTheIdsTheBoxGivesThem() {
        String id = put(content("ownPlaces", List.of(own(" Museum ")))).statusCode(200)
                .body("ownPlaces[0].id", matchesPattern("own/[0-9a-f-]{36}"))
                .body("ownPlaces[0].name", equalTo("Museum"))
                .extract().path("ownPlaces[0].id");

        put(content("ownPlaces", List.of(own("Neu"), own("Museum", "id", id)))).statusCode(200)
                .body("ownPlaces[1].id", equalTo(id)).body("ownPlaces[0].id", not(equalTo(id)));
    }

    static Stream<Arguments> foreignProperties() {
        return Stream.of(Arguments.of("name", "Krone"), Arguments.of("category", "bars"), Arguments.of("lat", 50),
                Arguments.of("lon", 10), Arguments.of("position", Map.of("lat", 50, "lon", 10)),
                Arguments.of("address", "Markt 1"), Arguments.of("phone", "030 12345"),
                Arguments.of("hours", List.of()));
    }

    @ParameterizedTest
    @MethodSource("foreignProperties")
    void anAdditionCannotSayWhatTheMapDataSay(String property, Object value) {
        Map<String, Object> outside = addition("node/1");
        outside.put(property, value);
        put(content("additions", List.of(outside))).statusCode(400).body("code", equalTo("validation-failed"))
                .body(containsString(property));
        put(content("additions", List.of(addition("node/1", property, value)))).statusCode(400);

        get("").body("additions", hasSize(0));
    }

    static Stream<Arguments> unusableContents() {
        Map<String, String> german = Map.of("de", "Text");
        return Stream.of(
                Arguments.of("a second addition", content("additions", List.of(addition("node/1"), addition("node/1")))),
                Arguments.of("no place", content("additions", List.of(map("extras", map())))),
                Arguments.of("no id", content("additions", List.of(addition("node/1 or 1=1")))),
                Arguments.of("an empty addition", content("additions", Arrays.asList((Object) null))),
                Arguments.of("an empty own place", content("ownPlaces", Arrays.asList((Object) null))),
                Arguments.of("too many places", content("additions", IntStream.rangeClosed(1, 60)
                        .mapToObj(i -> addition("node/" + i)).toList(), "ownPlaces", IntStream.rangeClosed(1, 41)
                                .mapToObj(i -> own("O" + i)).toList())),
                Arguments.of("seven categories", content("categories", List.of("restaurants", "cafes", "bars", "sights",
                        "culture", "nature", "swimming"))),
                Arguments.of("a category twice", content("categories", List.of("bars", "bars"))),
                Arguments.of("an unknown category", content("categories", List.of("casinos"))),
                Arguments.of("off the map", map("position", Map.of("lat", 91, "lon", 0))),
                Arguments.of("no number", map("position", Map.of("lat", "NaN", "lon", 0))),
                Arguments.of("half a position", map("position", Map.of("lat", 50))),
                Arguments.of("own place without a name", content("ownPlaces", List.of(own("  ")))),
                Arguments.of("own place in two lines", content("ownPlaces", List.of(own("A\nB")))),
                Arguments.of("U+0000", content("ownPlaces", List.of(own("A", "address", "x\0")))),
                Arguments.of("a phone number with letters", content("ownPlaces", List.of(own("A", "phone", "tel:12345")))),
                Arguments.of("own place without coordinates", content("ownPlaces", List.of(map("name", "A",
                        "category", "bars")))),
                Arguments.of("an invented id", content("ownPlaces", List.of(own("A", "id", "node/1")))),
                Arguments.of("a long note", content("additions", List.of(addition("node/1", "note",
                        Map.of("de", "x".repeat(501)))))),
                Arguments.of("a note without the main language", content("additions", List.of(addition("node/1", "note",
                        Map.of("en", "Text"))))),
                Arguments.of("an unknown placeholder", content("additions", List.of(addition("node/1", "note",
                        Map.of("de", "Hallo {guest}"))))),
                Arguments.of("a signature in two lines", content("signature", Map.of("de", "A\nB"))),
                Arguments.of("six images", content("additions", List.of(addition("node/1", "images",
                        List.of(1, 2, 3, 4, 5, 6))))),
                Arguments.of("an image twice", content("additions", List.of(addition("node/1", "images",
                        List.of(1, 1))))),
                Arguments.of("a benefit without its redemption", content("additions", List.of(addition("node/1",
                        "benefit", map("offer", german))))),
                Arguments.of("a benefit in empty words", content("additions", List.of(addition("node/1",
                        "benefit", map("offer", german, "redemption", Map.of()))))),
                Arguments.of("a last day that is none", content("additions", List.of(addition("node/1",
                        "benefit", map("offer", german, "redemption", german, "lastDay", "2027-02-30"))))));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("unusableContents")
    void unusableContentIsRefusedAndLeavesTheStoredOne(String name, Map<String, Object> content) {
        put(content("signature", Map.of("de", "Familie Huber"))).statusCode(200);

        put(content).statusCode(400).body("code", notNullValue());

        get("").body("signature.de", equalTo("Familie Huber"));
    }

    @ParameterizedTest
    @ValueSource(strings = { "http://example.org", "javascript:alert(1)", "https:", "https:///path", "example.org",
            "https://user@example.org", "https://example.org/a b", "https://example.org\n", "", "data:text/html,x" })
    void aLinkNeedsHttps(String link) {
        put(content("additions", List.of(addition("node/1", "link", link)))).statusCode(400);
    }

    @ParameterizedTest
    @ValueSource(strings = { "https://example.org", "https://www.gasthaus-müller.de/öffnung?a=1#b" })
    void anHttpsLinkIsStored(String link) {
        put(content("additions", List.of(addition("node/1", "link", link)))).statusCode(200)
                .body("additions[0].extras.link", equalTo(link));
    }

    @Test
    void anAdditionLeavesTheMapDataAsTheyAreAndShowsThePlaceOnce() {
        loaded(place("node/1", "Krone", PlaceCategory.CAFES, 2), place("node/2", "Linde", PlaceCategory.CAFES, 1));
        put(content()).statusCode(200);
        Map<String, Object> before = live().statusCode(200).extract().path("places.find { it.id == 'node/1' }");
        assertEquals("Krone", before.get("name"));
        assertEquals("Markt 1", before.get("address"));
        assertEquals(2000, before.get("distance"));
        assertEquals(List.of(), ((List<?>) before.get("hours")).get(6));

        int first = PlaceImages.upload(token);
        int second = PlaceImages.upload(token);
        put(content("additions", List.of(addition("node/1", "recommended", true, "partner", true, "images",
                List.of(second, first), "link", "https://example.org", "note", Map.of("de", "Gut", "en", "Good")))))
                .statusCode(200);

        live().body("places.id", contains("node/1", "node/2"))
                .body("places[0]", equalTo(before)).body("loading", equalTo(false))
                .body("loadedAt", notNullValue()).body("timeZone", equalTo("Europe/Berlin"));
        view().body(GUEST + ".extras.size()", equalTo(1))
                .body(GUEST + ".extras['node/1'].recommended", equalTo(true))
                .body(GUEST + ".extras['node/1'].partner", equalTo(true))
                .body(GUEST + ".extras['node/1'].images", contains(second, first))
                .body(GUEST + ".extras['node/1'].link", equalTo("https://example.org"))
                .body(GUEST + ".extras['node/1'].note", hasEntry("de", "Gut"));
    }

    @ParameterizedTest
    @CsvSource({ "node/1", "way/2" })
    void aPlaceTheMapDataHoldTwiceIsOneWhicheverIsAddedOrHidden(String chosen) {
        Place[] twice = { place("node/1", "Krone", PlaceCategory.CAFES, 1),
                place("way/2", "Krone", PlaceCategory.CAFES, 1.03) };
        loaded(twice);
        put(content()).statusCode(200);
        live().body("places.id", contains("node/1"));
        get("/categories").body("find { it.category == 'cafes' }.count", equalTo(1));

        put(content("additions", List.of(addition(chosen, "recommended", true)))).statusCode(200);
        live().body("places.id", contains(chosen)).body("places[0].distance", equalTo(1000));
        view().body(GUEST + ".extras['" + chosen + "'].recommended", equalTo(true));
        get("/places?query=krone").body("place", contains("node/1")).body("added", contains(true));
        get("/vanished").body("$", hasSize(0));

        put(content("hiddenPlaces", List.of(chosen), "additions", List.of(addition("node/1")))).statusCode(200);
        live().body("places", hasSize(0));

        put(content()).statusCode(200);
        put(content("additions", List.of(addition("node/1"), addition("way/2")))).statusCode(400)
                .body("message", containsString("additions[0]"));
        put(content("additions", List.of(addition("node/1")))).statusCode(200);
        put(content("additions", List.of(addition("node/1"), addition("way/2")))).statusCode(400)
                .body("message", containsString("additions[1]"));
    }

    @Test
    void whatNewDataMakeOnePlaceCanStillBeSavedAndTheManagerSeesIt() {
        loaded(place("node/1", "Krone", PlaceCategory.CAFES, 1), place("way/2", "Alte Krone", PlaceCategory.CAFES, 1.03),
                place("node/3", "Linde", PlaceCategory.CAFES, 2), place("way/4", "Linde", PlaceCategory.CAFES, 2.03));
        Map<String, Object> first = addition("way/2", "note", Map.of("de", "Erste"));
        Map<String, Object> second = addition("node/1", "note", Map.of("de", "Zweite"));
        put(content("additions", List.of(first, second))).statusCode(200);
        get("/vanished").body("$", hasSize(0));

        loaded(Set.of("node/1", "way/2"), place("node/1", "Krone", PlaceCategory.CAFES, 1),
                place("way/2", "Krone", PlaceCategory.CAFES, 1.03), place("node/3", "Linde", PlaceCategory.CAFES, 2),
                place("way/4", "Linde", PlaceCategory.CAFES, 2.03));
        put(content("additions", List.of(first, second), "signature", Map.of("de", "Familie Huber"))).statusCode(200)
                .body("additions", hasSize(2));
        live().body("places.id", contains("way/2", "node/3"));
        get("/vanished").body("place", contains("node/1")).body("shownInstead", contains("way/2"))
                .body("name", contains("Krone"));

        put(content("additions", List.of(second, first))).statusCode(200);
        put(content("additions", List.of(first, second, addition("node/3"), addition("way/4")))).statusCode(400)
                .body("message", containsString("additions[2]"));
        put(content("additions", List.of(first))).statusCode(200);
        put(content("additions", List.of(first, second))).statusCode(400);
    }

    @Test
    void contentThatCannotBeReadCanBeReplaced() {
        put(content()).statusCode(200);
        sql("update module_content set schema_version = 99");
        get("").statusCode(409);

        put(content("additions", List.of(addition("node/1")))).statusCode(200);
    }

    private static Map<String, Object> ownCafe(String name, double kmNorth, Object... more) {
        Map<String, Object> own = own(name, more);
        own.put("category", "cafes");
        own.put("lat", LAT + kmNorth / 111.195);
        own.put("lon", LON);
        return own;
    }

    @ParameterizedTest(name = "{0}, {1} km")
    @CsvSource({ "Café Krone,1.14,true", "CAFE  KRONE!,0.86,true", "Café Krone,1.16,false", "Krone,1,false" })
    void anOwnPlaceStandsForTheSameOneOfTheMapData(String name, double km, boolean same) {
        loaded(place("node/1", "Café Krone", PlaceCategory.CAFES, 1), place("node/2", "Linde", PlaceCategory.CAFES, 9),
                place("node/3", "Café Krone", PlaceCategory.BARS, 1));
        put(content("categories", List.of("cafes", "bars"), "ownPlaces", List.of(ownCafe(name, km, "id",
                "own/00000000-0000-4000-8000-000000000001")))).statusCode(200);

        List<String> ids = live().extract().path("places.id");
        assertEquals(same ? 3 : 4, ids.size());
        assertEquals(!same, ids.contains("node/1"));
        assertTrue(ids.contains("node/3"), "another category is another place");
        get("/categories").body("find { it.category == 'cafes' }.count", equalTo(same ? 1 : 2));
    }

    @Test
    void aReplacedPlaceLeavesRoomForTheNextOfThe150() {
        loaded(IntStream.rangeClosed(1, 151).mapToObj(i -> place("node/" + i, "Café " + i, PlaceCategory.CAFES,
                i / 10.0)).toArray(Place[]::new));
        put(content()).statusCode(200);
        live().body("places", hasSize(150)).body("places.id", not(hasItem("node/151")));

        put(content("ownPlaces", List.of(ownCafe("Café 1", 0.1)))).statusCode(200);
        live().body("places", hasSize(151)).body("places.id", hasItem("node/151")).body("places.id",
                not(hasItem("node/1")));
        get("/categories").body("find { it.category == 'cafes' }.count", equalTo(150));
    }

    @Test
    void anAdditionToAReplacedPlaceIsRefusedOrReportedButNeverLost() {
        String own = "own/00000000-0000-4000-8000-000000000001";
        Map<String, Object> krone = ownCafe("Krone", 1.1, "id", own, "extras", map("recommended", true));
        Map<String, Object> added = addition("node/1", "note", Map.of("de", "Alt"));
        loaded(place("node/1", "Krone", PlaceCategory.CAFES, 1));
        put(content("additions", List.of(added))).statusCode(200);

        put(content("additions", List.of(added), "ownPlaces", List.of(krone))).statusCode(400)
                .body("message", containsString("additions[0]")).body("message", containsString("ownPlaces"));
        put(content("ownPlaces", List.of(krone))).statusCode(200);
        put(content("additions", List.of(added), "ownPlaces", List.of(krone))).statusCode(400);

        // the name in the map data changes only later
        loaded(place("node/1", "Zur Krone", PlaceCategory.CAFES, 1));
        put(content("additions", List.of(added), "ownPlaces", List.of(krone))).statusCode(200);
        live().body("places", hasSize(2));
        loaded(Set.of("node/1"), place("node/1", "Krone", PlaceCategory.CAFES, 1));

        put(content("additions", List.of(added), "ownPlaces", List.of(krone))).statusCode(200)
                .body("additions[0].extras.note.de", equalTo("Alt"));
        live().body("places.id", contains(own)).body("loading", equalTo(false));
        view().body(GUEST + ".extras.size()", equalTo(1)).body(GUEST + ".extras['" + own + "'].recommended",
                equalTo(true)).body(not(containsString("Alt")));
        get("/vanished").body("place", contains("node/1")).body("shownInstead", contains(own));

        // also when the map data lack it
        loaded(Set.of("node/1"), place("node/2", "Linde", PlaceCategory.CAFES, 3));
        live().body("places.id", contains(own, "node/2"));
        get("/vanished").body("shownInstead", contains(own));

        put(content("additions", List.of(added))).statusCode(200);
        live().body("places.id", contains("node/1", "node/2"));
        get("/vanished").body("place", contains("node/1")).body("shownInstead", contains(nullValue()));
    }

    @Test
    void hiddenWinsOverAddedAndGuestsLearnNothingOfIt() {
        loaded(place("node/1", "Krone", PlaceCategory.CAFES, 1), place("node/2", "Linde", PlaceCategory.CAFES, 2));
        put(content("additions", List.of(addition("node/1", "note", Map.of("de", "Geheim"))),
                "hiddenPlaces", List.of("node/1", "node/1"))).statusCode(200).body("hiddenPlaces", hasSize(1));

        live().body("places.id", contains("node/2")).body(not(containsString("node/1")))
                .body("keySet()", equalTo(Set.of("loading", "loadedAt", "timeZone", "places", "stops", "route")));
        view().body(GUEST + ".extras.size()", equalTo(0)).body(not(containsString("Geheim")))
                .body(not(containsString("node/1")))
                .body(GUEST + ".keySet()", equalTo(Set.of("version", "mapVersion", "position", "categories",
                        "signature", "extras")));
        get("/places?query=krone").body("hidden", contains(true)).body("added", contains(true));
        get("/categories").body("find { it.category == 'cafes' }.count", equalTo(1));
    }

    @Test
    void theNearest150OfEachChosenCategoryWithin25KilometresAndEveryPlaceOfTheManager() {
        List<Place> places = new ArrayList<>();
        for (int i = 1; i <= 160; i++) {
            places.add(place("node/" + i, "Café " + i, PlaceCategory.CAFES, i / 10.0));
        }
        places.add(place("node/201", "Nah", PlaceCategory.RESTAURANTS, 24.9));
        places.add(place("node/202", "Fern", PlaceCategory.RESTAURANTS, 25.1));
        places.add(place("node/203", "Bar", PlaceCategory.BARS, 1));
        places.add(place("node/204", "Bar 2", PlaceCategory.BARS, 1));
        loaded(places.toArray(Place[]::new));

        put(content("categories", List.of("cafes", "restaurants"),
                "additions", List.of(addition("node/202"), addition("node/160"), addition("node/204")),
                "ownPlaces", List.of(own("Museum", "extras", map("recommended", true)), own("Turm", "lat", LAT, "lon",
                        LON)), "hiddenPlaces", List.of("node/1"))).statusCode(200);

        List<String> ids = live().body("places[0].name", equalTo("Museum")).body("places[0].category",
                equalTo("culture")).body("places[1].name", equalTo("Turm")).body("places[1].distance", equalTo(0))
                .extract().path("places.id");
        assertEquals(150 + 1 + 3 + 2, ids.size());
        assertEquals(ids.size(), Set.copyOf(ids).size());
        assertTrue(ids.containsAll(List.of("node/151", "node/160", "node/201", "node/202", "node/204")));
        assertFalse(ids.contains("node/152") || ids.contains("node/203") || ids.contains("node/1"));
        get("/categories").body("$", hasSize(11))
                .body("find { it.category == 'cafes' }.count", equalTo(159))
                .body("find { it.category == 'restaurants' }.count", equalTo(1))
                .body("find { it.category == 'health' }.count", equalTo(0));
    }

    @Test
    void anAddedPlaceSurvivesNewDataVanishesAndComesBack() {
        loaded(place("node/1", "Krone", PlaceCategory.CAFES, 1), place("node/2", "Linde", PlaceCategory.CAFES, 2));
        put(content("additions", List.of(addition("node/1", "note", Map.of("de", "Gut")), addition("node/9"))))
                .statusCode(200);
        String before = view().extract().path(GUEST + ".version");

        loaded(Set.of("node/1", "node/9"), place("node/1", "Krone neu", PlaceCategory.BARS, 1));
        live().body("places.id", contains("node/1")).body("places.name", contains("Krone neu"))
                .body("places.category", contains("bars"));
        get("/vanished").body("place", contains("node/9")).body("[0].name", nullValue());

        loaded(Set.of("node/1", "node/9"), place("node/3", "Neu", PlaceCategory.CAFES, 3));
        live().body("places.id", contains("node/1", "node/3")).body("places[0].name", equalTo("Krone neu"))
                .body("places[0].hours", hasSize(7));
        get("/vanished").body("place", contains("node/1", "node/9")).body("[0].name", equalTo("Krone neu"))
                .body("[0].address", equalTo("Markt 1"));
        get("/places?query=krone").body("$", hasSize(0));

        put(content()).statusCode(200);
        live().body("places.id", contains("node/3"));
        put(content("additions", List.of(addition("node/1")))).statusCode(200);

        loaded(Set.of("node/1"), place("node/1", "Krone wieder", PlaceCategory.CAFES, 1));
        live().body("places.name", contains("Krone wieder"));
        get("/vanished").body("$", hasSize(0));
        assertNotEquals(before, view().extract().path(GUEST + ".version"));
    }

    @Test
    void theViewChangesWithTheContentAndWithTheData() {
        put(content("ownPlaces", List.of(own("Museum")))).statusCode(200);
        String first = version();
        put(content("ownPlaces", List.of(own("Turm")))).statusCode(200);
        String second = version();
        loaded(place("node/1", "Krone", PlaceCategory.CAFES, 1));
        String third = version();

        assertEquals(3, Set.of(first, second, third).size());
        assertEquals(third, version());
    }

    /** From what a new request answers, whatever the box says about changes. */
    private String version() {
        return view().extract().path(GUEST + ".version");
    }

    /** In the first of these zones it is always a day later than in the second. */
    @Test
    void aBenefitEndsAfterItsLastDayWhereThePropertyIs() {
        LocalDate lastDay = LocalDate.now(ZoneId.of("Pacific/Pago_Pago"));
        put(content("ownPlaces", List.of(own("Museum", "extras", map("benefit", map("offer", Map.of("de", "10 %"),
                "redemption", Map.of("de", "Karte"), "lastDay", lastDay.toString())))))).statusCode(200);
        String benefit = GUEST + ".extras.values()[0].benefit";

        sql("update property set timezone = 'Pacific/Pago_Pago'");
        assertBenefit(benefit, "10 %");
        sql("update property set timezone = 'Pacific/Kiritimati'");
        assertBenefit(benefit, null);
        get("").body("ownPlaces[0].extras.benefit.offer.de", equalTo("10 %"));
    }

    private void assertBenefit(String path, String offer) {
        view().body(GUEST + ".extras.size()", equalTo(1)).body(path + "?.offer?.de", equalTo(offer));
    }

    @Test
    void textsAreResolvedForTheGuest() {
        sql("insert into stay (room_id, display_name, check_in, check_out, status) values (" + roomId
                + ", 'Anna', now() - interval '1 hour', now() + interval '1 hour', 'BOOKED')");
        put(content("signature", Map.of("de", "Familie Huber"), "ownPlaces", List.of(own("Museum", "extras",
                map("note", Map.of("de", "Tipp für {stay.displayName}")))))).statusCode(200);

        view().body(GUEST + ".signature.en", equalTo("Familie Huber"))
                .body(GUEST + ".extras.values()[0].note.de", equalTo("Tipp für Anna"));
    }

    @Test
    void theSearchFindsEveryWordInTheNameTheNearestFirst() {
        get("/places?query=krone").statusCode(503).body("code", equalTo("umgebung-places-missing"));
        get("/categories").statusCode(200).body("count", everyItem(nullValue()));

        loaded(Stream.concat(Stream.of(place("node/1", "Café Zur Mühle", PlaceCategory.CAFES, 9),
                place("node/2", "Mühlencafé", PlaceCategory.CAFES, 3)),
                IntStream.range(10, 40).mapToObj(i -> place("node/" + i, "Bar " + i, PlaceCategory.BARS, i)))
                .toArray(Place[]::new));
        get("/places?query=cafe").statusCode(200).body("distance", everyItem(nullValue()));
        put(content()).statusCode(200);

        admin().queryParam("query", "  MÜHLE cafe").when().get(PATH + "/places").then().statusCode(200)
                .body("place", contains("node/2", "node/1")).body("distance", contains(3000, 9000))
                .body("[0].phone", equalTo("030 12345")).body("[0].category", equalTo("cafes"));
        get("/places?query=bar").body("$", hasSize(20)).body("[0].place", equalTo("node/10"));
        admin().queryParam("query", "%%").when().get(PATH + "/places").then().statusCode(400).body("code", equalTo("validation-failed"));
        admin().queryParam("query", " a ").when().get(PATH + "/places").then().statusCode(400);
    }

    @Test
    void aStoredPositionLoadsThePlacesAndTheStateSaysHowItGoes() throws IOException {
        get("/state").statusCode(200).body("loading", equalTo(false))
                .body("map.state", equalTo("never-loaded")).body("places.state", equalTo("never-loaded"));
        admin().when().post(PATH + "/update").then().statusCode(409)
                .body("code", equalTo("umgebung-position-missing"));

        LogSweep logs = new LogSweep();
        logs.start();
        try (FakeMapServer server = new FakeMapServer(URI.create(url).getPort())) {
            server.places("261208", new PbfFixture().node(1, 50, 10, "amenity", "cafe", "name", "Krone").file());
            server.hold();
            put(content("automaticUpdates", true)).statusCode(200);
            await(() -> !server.requests.isEmpty());
            live().body("loading", equalTo(true)).body("places", hasSize(0)).body("loadedAt", nullValue());
            get("/state").body("loading", equalTo(true)).body("map.state", equalTo("loading"));
            admin().when().post(PATH + "/update").then().statusCode(409)
                    .body("code", equalTo("umgebung-update-running"));
            server.release();
            await(() -> !loader.loading());

            live().body("loading", equalTo(false)).body("places.name", hasItem("Krone"));
            get("/state").body("loading", equalTo(false))
                    .body("places.state", equalTo("finished")).body("places.matchesPosition", equalTo(true))
                    .body("places.loadedAt", notNullValue()).body("places.retryAt", nullValue())
                    .body("map.state", equalTo("failed")).body("map.error", equalTo("invalid"))
                    .body("map.loadedAt", nullValue()).body("map.checkedAt", notNullValue())
                    .body("map.retryAt", notNullValue()).body("map.matchesPosition", equalTo(false));

            admin().when().post(PATH + "/update").then().statusCode(202)
                    .body("map.state", notNullValue());
            await(() -> !loader.loading());
            admin().when().post(PATH + "/update").then().statusCode(429)
                    .header("Retry-After", matchesPattern("3[56]\\d\\d"))
                    .body("code", equalTo("umgebung-update-too-soon"));
            put(content()).statusCode(200);
            get("/state").body("map.retryAt", nullValue());
        } finally {
            logs.stop();
        }
        for (LogRecord record : logs.records()) {
            String text = record.getMessage() + Arrays.toString(record.getParameters()) + record.getThrown();
            for (String trace : List.of("012345", "054321", AREA.key(), "50.0", "10.1", "Krone")) {
                assertFalse(text.contains(trace), text);
            }
        }
    }

    /** The most a kiosk may get; a longer answer it would not keep for when the box is off. */
    @Test
    void aThousandPlacesFitWhatAKioskStores() {
        List<Place> places = new ArrayList<>();
        PlaceCategory[] categories = { PlaceCategory.CAFES, PlaceCategory.RESTAURANTS, PlaceCategory.SIGHTS,
                PlaceCategory.NATURE, PlaceCategory.SHOPPING, PlaceCategory.FAMILY };
        for (int i = 0; i < 900; i++) {
            places.add(new Place("node/" + (10_000_000_000L + i), "Gasthaus Zum Goldenen Löwen " + i,
                    categories[i % 6], LAT + i / 10_000.0 + 0.0001234, LON + 0.1001234,
                    "Bürgermeister-Muster-Straße 123, 12345 Musterstadt", "+49 1234 567890",
                    OpeningHours.parse("Mo-Su 11:00-14:00,17:00-23:00")));
        }
        loaded(places.toArray(Place[]::new));
        put(content("ownPlaces", IntStream.range(0, 100).mapToObj(i -> own("Mein Lieblingsplatz " + i, "address",
                "Bürgermeister-Muster-Straße 123, 12345 Musterstadt")).toList())).statusCode(200);

        String answer = live().body("places", hasSize(1000)).extract().asString();
        assertTrue(answer.length() < 500_000, answer.length() + " characters");
    }

    @Test
    void theLiveDataTakeNoFilterButThatOfARoute() {
        put(content()).statusCode(200);
        given().header("Authorization", "Bearer " + deviceToken).queryParam("filter", "category:bars")
                .when().get("/api/guest/modules/umgebung/data").then().statusCode(400);
    }

    @Test
    void onlyAManagerMayUseTheManagersRequests() {
        for (String path : List.of("", "/places?query=krone", "/categories", "/vanished", "/state")) {
            given().header("Authorization", "Bearer " + deviceToken).when().get(PATH + path).then().statusCode(403);
            given().when().get(PATH + path).then().statusCode(401);
        }
        given().header("Authorization", "Bearer " + deviceToken).when().post(PATH + "/update").then()
                .statusCode(403);
        given().header("Authorization", "Bearer " + deviceToken).contentType("application/json").body(content())
                .when().put(PATH).then().statusCode(403);
    }
}
