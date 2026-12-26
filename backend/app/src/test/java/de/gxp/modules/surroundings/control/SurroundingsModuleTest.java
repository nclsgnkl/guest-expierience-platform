package de.gxp.modules.surroundings.control;

import static de.gxp.modules.surroundings.control.SurroundingsTables.await;
import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.everyItem;
import static org.hamcrest.Matchers.hasEntry;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.matchesPattern;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.URI;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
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
@TestProfile(SurroundingsModuleTest.FakeSource.class)
class SurroundingsModuleTest {

    public static class FakeSource implements QuarkusTestProfile {
        @Override
        public Map<String, String> getConfigOverrides() {
            try (ServerSocket free = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
                String source = "http://127.0.0.1:" + free.getLocalPort();
                return Map.of("gxp.surroundings.builds-url", source + "/builds.json",
                        "gxp.surroundings.map-url", source + "/",
                        "gxp.surroundings.extracts-url", source + "/index.json");
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
        }
    }

    private static final String PATH = "/api/manager/modules/surroundings";
    private static final String GUEST = "menu.items.find { it.key == 'surroundings' }.module";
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

    @ConfigProperty(name = "gxp.surroundings.builds-url")
    String url;

    private String token;
    private String deviceToken;
    private long roomId;
    private long auditMark;

    @BeforeEach
    void seed() {
        SurroundingsTables.clear(entityManager);
        token = ManagerFixtures.login();
        auditMark = number("select coalesce(max(id), 0) from audit_entry");
        roomId = number("select id from room where code = '1'");
        deviceToken = DeviceFixtures.seedDevice(entityManager, roomId, "Surroundings-Kiosk");
    }

    @AfterEach
    void cleanUp() {
        sql("delete from module_content");
        sql("delete from asset where kind = 'PLACE'");
        await(() -> !loader.loading());
        updates.forget();
        SurroundingsTables.clear(entityManager);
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
                .when().get("/api/guest/modules/surroundings/data").then();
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

    private static Map<String, Object> adopted(String place, Object... extras) {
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
                .body("adoptedPlaces", hasSize(0)).body("ownPlaces", hasSize(0))
                .body("automaticUpdates", equalTo(true));
        view().body(GUEST, nullValue());
        live().statusCode(404);

        put(Map.of("ownPlaces", List.of(own("Museum")))).statusCode(200);
        view().body(GUEST, nullValue());

        put(content()).statusCode(200);
        view().body(GUEST + ".position.lat", equalTo((float) LAT)).body(GUEST + ".mapVersion", nullValue());
        live().statusCode(200).body("places", hasSize(0));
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

    @Test
    void theSameContentSentTwiceIsNoOtherVersionWhenNewOwnPlacesBringTheirIds() {
        Map<String, Object> content = content("ownPlaces", List.of(own("Museum", "id", "own/" + UUID.randomUUID())));
        String version = put(content).statusCode(200).extract().header("ETag");

        put(content).statusCode(200).header("ETag", equalTo(version));
    }

    static Stream<Arguments> foreignProperties() {
        return Stream.of(Arguments.of("name", "Krone"), Arguments.of("category", "bars"), Arguments.of("lat", 50),
                Arguments.of("lon", 10), Arguments.of("position", Map.of("lat", 50, "lon", 10)),
                Arguments.of("address", "Markt 1"), Arguments.of("phone", "030 12345"),
                Arguments.of("hours", List.of()));
    }

    @ParameterizedTest
    @MethodSource("foreignProperties")
    void anAdoptedPlaceCannotSayWhatTheMapDataSay(String property, Object value) {
        Map<String, Object> outside = adopted("node/1");
        outside.put(property, value);
        put(content("adoptedPlaces", List.of(outside))).statusCode(400).body("code", equalTo("validation-failed"))
                .body(containsString(property));
        put(content("adoptedPlaces", List.of(adopted("node/1", property, value)))).statusCode(400);

        get("").body("adoptedPlaces", hasSize(0));
    }

    /** Else the request would say that all went well, and every adopted place were gone. */
    @ParameterizedTest
    @ValueSource(strings = { "additions", "adoptedPlace", "hiddenPlaces", "categories" })
    void aFieldTheSettingsDoNotHaveIsRefusedAndTheAdoptedPlacesStay(String field) {
        put(content("adoptedPlaces", List.of(adopted("node/1")))).statusCode(200);

        put(content(field, List.of(adopted("node/2")))).statusCode(400).body("code", equalTo("validation-failed"))
                .body(containsString(field));

        get("").body("adoptedPlaces.place", contains("node/1"));
    }

    static Stream<Arguments> unusableContents() {
        Map<String, String> german = Map.of("de", "Text");
        return Stream.of(
                Arguments.of("a place twice", content("adoptedPlaces", List.of(adopted("node/1"), adopted("node/1")))),
                Arguments.of("no place", content("adoptedPlaces", List.of(map("extras", map())))),
                Arguments.of("no id", content("adoptedPlaces", List.of(adopted("node/1 or 1=1")))),
                Arguments.of("an empty adopted place", content("adoptedPlaces", Arrays.asList((Object) null))),
                Arguments.of("an empty own place", content("ownPlaces", Arrays.asList((Object) null))),
                Arguments.of("too many places", content("adoptedPlaces", IntStream.rangeClosed(1, 60)
                        .mapToObj(i -> adopted("node/" + i)).toList(), "ownPlaces", IntStream.rangeClosed(1, 41)
                                .mapToObj(i -> own("O" + i)).toList())),
                Arguments.of("an unknown category", content("ownPlaces", List.of(own("A", "category", "casinos")))),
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
                Arguments.of("a long note", content("adoptedPlaces", List.of(adopted("node/1", "note",
                        Map.of("de", "x".repeat(501)))))),
                Arguments.of("a note without the main language", content("adoptedPlaces", List.of(adopted("node/1", "note",
                        Map.of("en", "Text"))))),
                Arguments.of("an unknown placeholder", content("adoptedPlaces", List.of(adopted("node/1", "note",
                        Map.of("de", "Hallo {guest}"))))),
                Arguments.of("a signature in two lines", content("signature", Map.of("de", "A\nB"))),
                Arguments.of("six images", content("adoptedPlaces", List.of(adopted("node/1", "images",
                        List.of(1, 2, 3, 4, 5, 6))))),
                Arguments.of("an image twice", content("adoptedPlaces", List.of(adopted("node/1", "images",
                        List.of(1, 1))))),
                Arguments.of("a benefit without its redemption", content("adoptedPlaces", List.of(adopted("node/1",
                        "benefit", map("offer", german))))),
                Arguments.of("a benefit in empty words", content("adoptedPlaces", List.of(adopted("node/1",
                        "benefit", map("offer", german, "redemption", Map.of()))))),
                Arguments.of("a last day that is none", content("adoptedPlaces", List.of(adopted("node/1",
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
        put(content("adoptedPlaces", List.of(adopted("node/1", "link", link)))).statusCode(400);
    }

    @ParameterizedTest
    @ValueSource(strings = { "https://example.org", "https://www.gasthaus-müller.de/öffnung?a=1#b" })
    void anHttpsLinkIsStored(String link) {
        put(content("adoptedPlaces", List.of(adopted("node/1", "link", link)))).statusCode(200)
                .body("adoptedPlaces[0].extras.link", equalTo(link));
    }

    @Test
    void guestsSeeNothingOfTheMapDataButWhatTheManagerAdopted() {
        loaded(place("node/1", "Krone", PlaceCategory.CAFES, 2), place("node/2", "Linde", PlaceCategory.CAFES, 1));
        put(content()).statusCode(200);
        live().statusCode(200).body("places", hasSize(0)).body("loadedAt", nullValue());

        put(content("adoptedPlaces", List.of(map("place", "node/1")))).statusCode(200)
                .body("adoptedPlaces[0].extras.recommended", equalTo(false));
        live().body("places.id", contains("node/1")).body("places[0].name", equalTo("Krone"))
                .body("places[0].category", equalTo("cafes")).body("places[0].address", equalTo("Markt 1"))
                .body("places[0].phone", equalTo("030 12345")).body("places[0].distance", equalTo(2000))
                .body("places[0].hours[0]", contains("09:00-18:00")).body("places[0].hours[6]", hasSize(0))
                .body("loadedAt", notNullValue()).body("timeZone", equalTo("Europe/Berlin"));
        view().body(GUEST + ".extras['node/1'].recommended", equalTo(false))
                .body(GUEST + ".extras['node/1'].images", hasSize(0));
    }

    @Test
    void whatTheManagerAddsLeavesTheMapDataAsTheyAre() {
        loaded(place("node/1", "Krone", PlaceCategory.CAFES, 2));
        put(content("adoptedPlaces", List.of(adopted("node/1")))).statusCode(200);
        Map<String, Object> before = live().extract().path("places[0]");

        int first = PlaceImages.upload(token);
        int second = PlaceImages.upload(token);
        put(content("adoptedPlaces", List.of(adopted("node/1", "recommended", true, "partner", true, "images",
                List.of(second, first), "link", "https://example.org", "note", Map.of("de", "Gut", "en", "Good")))))
                .statusCode(200);

        live().body("places", contains(before));
        view().body(GUEST + ".extras.size()", equalTo(1))
                .body(GUEST + ".extras['node/1'].recommended", equalTo(true))
                .body(GUEST + ".extras['node/1'].partner", equalTo(true))
                .body(GUEST + ".extras['node/1'].images", contains(second, first))
                .body(GUEST + ".extras['node/1'].link", equalTo("https://example.org"))
                .body(GUEST + ".extras['node/1'].note", hasEntry("de", "Gut"));
    }

    @ParameterizedTest
    @CsvSource({ "node/1", "way/2" })
    void aPlaceTheMapDataHoldTwiceIsOneWhicheverIsAdopted(String chosen) {
        loaded(place("node/1", "Krone", PlaceCategory.CAFES, 1), place("way/2", "Krone", PlaceCategory.CAFES, 1.03));
        put(content()).statusCode(200);
        get("/places?query=krone").body("place", contains("node/1")).body("adopted", contains(false));

        put(content("adoptedPlaces", List.of(adopted(chosen)))).statusCode(200);
        live().body("places.id", contains(chosen)).body("places[0].distance", equalTo(1000));
        get("/places?query=krone").body("place", contains("node/1")).body("adopted", contains(true));
        get("/places/adopted").body("place", contains(chosen)).body("gone", contains(false));
    }

    /** What the manager chose twice is there twice; nothing is refused or hidden. */
    @Test
    void anOwnPlaceStandsBesideTheAdoptedOneOfTheSameName() {
        loaded(place("node/1", "Krone", PlaceCategory.CAFES, 1));
        String own = "own/00000000-0000-4000-8000-000000000001";
        put(content("adoptedPlaces", List.of(adopted("node/1", "note", Map.of("de", "Erste"))), "ownPlaces",
                List.of(own("Krone", "id", own, "category", "cafes", "lat", LAT + 1 / 111.195, "lon", LON, "extras",
                        map("note", Map.of("de", "Zweite")))))).statusCode(200);

        live().body("places.id", contains("node/1", own)).body("places.name", contains("Krone", "Krone"))
                .body("places[1].hours", nullValue());
        view().body(GUEST + ".extras['node/1'].note.de", equalTo("Erste"))
                .body(GUEST + ".extras['" + own + "'].note.de", equalTo("Zweite"));
    }

    @Test
    void guestsGetTheirPlacesWithoutAnythingForTheManager() {
        loaded(place("node/1", "Krone", PlaceCategory.CAFES, 1));
        put(content("adoptedPlaces", List.of(adopted("node/1")))).statusCode(200);

        live().body("keySet()", equalTo(Set.of("loadedAt", "timeZone", "places", "stops", "route")))
                .body("places[0].keySet()", equalTo(Set.of("id", "name", "category", "lat", "lon", "distance",
                        "address", "phone", "hours")));
        view().body(GUEST + ".keySet()", equalTo(Set.of("version", "mapVersion", "position", "signature",
                "extras")));
    }

    @Test
    void contentThatCannotBeReadCanBeReplaced() {
        put(content()).statusCode(200);
        sql("update module_content set schema_version = 99");
        get("").statusCode(409);

        put(content("adoptedPlaces", List.of(adopted("node/1")))).statusCode(200);
    }

    @Test
    void anAdoptedPlaceFollowsNewDataVanishesAndComesBack() {
        loaded(place("node/1", "Krone", PlaceCategory.CAFES, 1), place("node/2", "Linde", PlaceCategory.CAFES, 2));
        put(content("adoptedPlaces", List.of(adopted("node/1", "note", Map.of("de", "Gut"))))).statusCode(200);
        String before = version();

        loaded(Set.of("node/1"), place("node/1", "Krone neu", PlaceCategory.BARS, 1));
        live().body("places.name", contains("Krone neu")).body("places.category", contains("bars"));
        get("/places/adopted").body("name", contains("Krone neu")).body("category", contains("bars"))
                .body("gone", contains(false)).body("adopted", contains(true));
        assertNotEquals(before, version());

        loaded(Set.of("node/1"), place("node/3", "Neu", PlaceCategory.CAFES, 3));
        live().body("places.id", contains("node/1")).body("places[0].name", equalTo("Krone neu"))
                .body("places[0].hours", hasSize(7)).body("loadedAt", notNullValue());
        view().body(GUEST + ".extras['node/1'].note.de", equalTo("Gut"));
        get("/places/adopted").body("name", contains("Krone neu")).body("address", contains("Markt 1"))
                .body("distance", contains(1000)).body("hours[0]", hasSize(7)).body("gone", contains(true));
        get("/places?query=krone").body("$", hasSize(0));

        // a failed update changes nothing of it
        store.started(AreaPart.PLACES, AREA, false);
        store.failed(AreaPart.PLACES, LoadException.DOWNLOAD_FAILED);
        live().body("places.name", contains("Krone neu"));

        loaded(Set.of("node/1"), place("node/1", "Krone wieder", PlaceCategory.CAFES, 1));
        live().body("places.name", contains("Krone wieder"));
        get("/places/adopted").body("gone", contains(false));
    }

    /** What often happens to a place in OpenStreetMap. */
    @Test
    void anAdoptedPointThatBecameABuildingStaysCurrent() {
        loaded(place("node/1", "Krone", PlaceCategory.CAFES, 1));
        put(content("adoptedPlaces", List.of(adopted("node/1", "recommended", true)))).statusCode(200);

        loaded(Set.of("node/1"), new Place("way/2", "Krone", PlaceCategory.CAFES, LAT + 1.03 / 111.195, LON,
                "Markt 2", "030 99999", null));

        live().body("places.id", contains("node/1")).body("places[0].address", equalTo("Markt 2"))
                .body("places[0].phone", equalTo("030 99999"));
        view().body(GUEST + ".extras['node/1'].recommended", equalTo(true));
        get("/places/adopted").body("place", contains("node/1")).body("address", contains("Markt 2"))
                .body("gone", contains(false));
        get("/places?query=krone").body("place", contains("way/2")).body("adopted", contains(true));
    }

    private static Place krone(String id, String name, double metres, String phone, String hours) {
        return new Place(id, name, PlaceCategory.CAFES, LAT + (1 + metres / 1000) / 111.195, LON, null, phone,
                hours == null ? null : OpeningHours.parse(hours));
    }

    private static final Place POINT = krone("node/1", "Krone", 0, "030 11111", "08:00-18:00");
    private static final Place BUILDING = krone("way/2", "Krone", 30, "030 22222", "10:00-16:00");
    private static final Place OTHER = place("node/9", "Linde", PlaceCategory.BARS, 3);

    /** One load after the other, each keeping what is adopted. */
    private void loadedInTurn(List<List<Place>> loads) {
        Set<String> adopted = Set.copyOf(get("").extract().<List<String>>path("adoptedPlaces.place"));
        loads.forEach(places -> loaded(adopted, places.toArray(Place[]::new)));
    }

    static Stream<Arguments> successors() {
        Place renamed = krone("way/2", "Krone am Markt", 30, "030 33333", "11:00-15:00");
        Place moved = krone("way/2", "Krone", 80, "030 33333", null);
        Place relation = krone("relation/3", "Krone", 60, "030 44444", "12:00-14:00");
        Place renamedRelation = krone("relation/3", "Krone 3", 60, "030 55555", null);
        List<Place> point = List.of(POINT);
        List<Place> building = List.of(BUILDING);
        List<Place> nothing = List.of(OTHER);
        return Stream.of(
                Arguments.of("gone: as last shown", List.of(point, building, nothing), "Krone", "030 22222",
                        "10:00-16:00", 1030, true),
                Arguments.of("still gone", List.of(point, building, nothing, nothing), "Krone", "030 22222",
                        "10:00-16:00", 1030, true),
                Arguments.of("renamed", List.of(point, building, List.of(renamed)), "Krone am Markt", "030 33333",
                        "11:00-15:00", 1030, false),
                Arguments.of("renamed, then gone", List.of(point, building, List.of(renamed), nothing),
                        "Krone am Markt", "030 33333", "11:00-15:00", 1030, true),
                Arguments.of("moved, without hours", List.of(point, building, List.of(moved)), "Krone", "030 33333",
                        null, 1080, false),
                Arguments.of("moved, without hours, then gone", List.of(point, building, List.of(moved), nothing),
                        "Krone", "030 33333", null, 1080, true),
                Arguments.of("gone and back under another name", List.of(point, building, nothing, List.of(renamed)),
                        "Krone am Markt", "030 33333", "11:00-15:00", 1030, false),
                // from the point farther than one place can reach
                Arguments.of("a chain", List.of(point, building, List.of(relation)), "Krone", "030 44444",
                        "12:00-14:00", 1060, false),
                Arguments.of("a chain, renamed", List.of(point, building, List.of(relation), List.of(renamedRelation)),
                        "Krone 3", "030 55555", null, 1060, false),
                Arguments.of("a chain with a gap", List.of(point, building, nothing, List.of(relation), nothing),
                        "Krone", "030 44444", "12:00-14:00", 1060, true),
                Arguments.of("the chosen one comes back", List.of(point, building, List.of(POINT, renamed)), "Krone",
                        "030 11111", "08:00-18:00", 1000, false),
                Arguments.of("comes back and goes", List.of(point, building, nothing, point, nothing), "Krone",
                        "030 11111", "08:00-18:00", 1000, true));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("successors")
    void anAdoptedPlaceIsAsItsSuccessorIsOrLastWas(String name, List<List<Place>> loads, String shown, String phone,
            String hours, int distance, boolean gone) {
        put(content("adoptedPlaces", List.of(adopted("node/1")))).statusCode(200);

        loadedInTurn(loads);

        live().body("places.id", contains("node/1")).body("places[0].name", equalTo(shown))
                .body("places[0].phone", equalTo(phone)).body("places[0].distance", equalTo(distance))
                .body("places[0].hours", hours == null ? nullValue() : hasSize(7));
        if (hours != null) {
            live().body("places[0].hours[0]", contains(hours));
        }
        get("/places/adopted").body("name", contains(shown)).body("phone", contains(phone))
                .body("gone", contains(gone));
    }

    @Test
    void twoAdoptedPlacesCanHaveOneSuccessor() {
        put(content("adoptedPlaces", List.of(adopted("node/1"), adopted("node/5")))).statusCode(200);
        Place second = krone("node/5", "Krone", 70, "030 55555", null);
        Place renamed = krone("way/2", "Krone am Markt", 30, "030 33333", null);

        loadedInTurn(List.of(List.of(POINT, second), List.of(BUILDING), List.of(renamed)));
        live().body("places.id", contains("node/1", "node/5")).body("places.phone", contains("030 33333", "030 33333"));

        loadedInTurn(List.of(List.of(OTHER)));
        live().body("places.name", contains("Krone am Markt", "Krone am Markt"));
        // each has its own last state: the manager may give up one of them
        put(content("adoptedPlaces", List.of(adopted("node/5")))).statusCode(200);
        loadedInTurn(List.of(List.of(OTHER), List.of(OTHER)));
        live().body("places.name", contains("Krone am Markt")).body("places.phone", contains("030 33333"));
    }

    /** The manager saves without waiting, and what the search had shown is not lost. */
    @Test
    void aPlaceAdoptedWhileALoadIsWrittenStaysKnownThoughTheNewDataLackIt() {
        loaded(POINT, OTHER);
        put(content()).statusCode(200);

        store.started(AreaPart.PLACES, AREA, false);
        store.replacePlaces(AREA, "new", List.of(OTHER), () -> {
            put(content("adoptedPlaces", List.of(adopted("node/1")))).statusCode(200);
            return Set.of();
        });
        get("/places/adopted").body("name", contains("Krone")).body("gone", contains(true));
        live().body("places.name", contains("Krone"));
        get("/places?query=krone").body("$", hasSize(0));

        loadedInTurn(List.of(List.of(OTHER)));
        live().body("places.phone", contains("030 11111"));
    }

    @Test
    void anAdoptedPlaceTheBoxDoesNotKnowIsOnlyInTheOverview() {
        put(content("adoptedPlaces", List.of(adopted("node/9"), adopted("node/1")))).statusCode(200);
        get("/places/adopted").statusCode(200).body("place", contains("node/9", "node/1"))
                .body("gone", contains(true, true));

        loaded(place("node/1", "Krone", PlaceCategory.CAFES, 1));
        live().body("places.id", contains("node/1"));
        get("/places/adopted").body("place", contains("node/9", "node/1")).body("gone", contains(true, false))
                .body("adopted", contains(true, true)).body("name", contains(null, "Krone"))
                .body("[0].category", nullValue()).body("[0].lat", nullValue()).body("[0].hours", nullValue());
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
    void theSearchFindsByNameByCategoryOrByBothTheNearestFirst() {
        get("/places?query=krone").statusCode(503).body("code", equalTo("surroundings-places-missing"));

        loaded(Stream.concat(Stream.of(place("node/1", "Café Zur Mühle", PlaceCategory.CAFES, 9),
                place("node/2", "Mühlencafé", PlaceCategory.CAFES, 3),
                place("node/3", "Mühlen-Bar", PlaceCategory.BARS, 1)),
                IntStream.range(10, 40).mapToObj(i -> place("node/" + i, "Bar " + i, PlaceCategory.BARS, i)))
                .toArray(Place[]::new));
        get("/places?query=cafe").statusCode(200).body("distance", everyItem(nullValue()));
        put(content("adoptedPlaces", List.of(adopted("node/1")))).statusCode(200);

        found("  MÜHLE cafe", null).statusCode(200)
                .body("place", contains("node/2", "node/1")).body("distance", contains(3000, 9000))
                .body("adopted", contains(false, true)).body("gone", contains(false, false))
                .body("[0].phone", equalTo("030 12345")).body("[0].category", equalTo("cafes"))
                .body("[0].address", equalTo("Markt 1")).body("[0].hours[0]", contains("09:00-18:00"));
        found(null, "cafes").body("place", contains("node/2", "node/1"));
        found("mühle", "bars").body("place", contains("node/3"));
        found(null, "bars").body("$", hasSize(20)).body("[0].place", equalTo("node/3"))
                .body("[1].place", equalTo("node/10"));
        found("mühle", "health").statusCode(200).body("$", hasSize(0));
    }

    @ParameterizedTest
    @CsvSource({ ",", "%%,", "' a ',", "%%,bars", ",casinos", "krone,casinos", ",''" })
    void aSearchForNothingOrAnUnknownCategoryIsRefused(String query, String category) {
        loaded(place("node/1", "Krone", PlaceCategory.CAFES, 1));
        found(query, category).statusCode(400).body("code", equalTo("validation-failed"));
    }

    private ValidatableResponse found(String query, String category) {
        RequestSpecification request = admin();
        if (query != null) {
            request.queryParam("query", query);
        }
        if (category != null) {
            request.queryParam("category", category);
        }
        return request.when().get(PATH + "/places").then();
    }

    @Test
    void aStoredPositionLoadsThePlacesAndTheStateSaysHowItGoes() throws IOException {
        get("/state").statusCode(200).body("loading", equalTo(false))
                .body("map.state", equalTo("never-loaded")).body("places.state", equalTo("never-loaded"));
        admin().when().post(PATH + "/update").then().statusCode(409)
                .body("code", equalTo("surroundings-position-missing"));

        LogSweep logs = new LogSweep();
        logs.start();
        try (FakeMapServer server = new FakeMapServer(URI.create(url).getPort())) {
            server.places("261208", new PbfFixture().node(1, 50, 10, "amenity", "cafe", "name", "Krone").file());
            server.hold();
            put(content("automaticUpdates", true, "adoptedPlaces", List.of(adopted("node/1")))).statusCode(200);
            await(() -> !server.requests.isEmpty());
            live().statusCode(200).body("places", hasSize(0)).body("loadedAt", nullValue());
            get("/state").body("loading", equalTo(true)).body("map.state", equalTo("loading"));
            admin().when().post(PATH + "/update").then().statusCode(409)
                    .body("code", equalTo("surroundings-update-running"));
            server.release();
            await(() -> !loader.loading());

            live().body("places.name", contains("Krone")).body("loadedAt", notNullValue());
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
                    .body("code", equalTo("surroundings-update-too-soon"));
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

    @Test
    void theLiveDataTakeNoFilterButThatOfARoute() {
        put(content()).statusCode(200);
        given().header("Authorization", "Bearer " + deviceToken).queryParam("filter", "category:bars")
                .when().get("/api/guest/modules/surroundings/data").then().statusCode(400);
    }

    @Test
    void onlyAManagerMayUseTheManagersRequests() {
        for (String path : List.of("", "/places?query=krone", "/places/adopted", "/state")) {
            given().header("Authorization", "Bearer " + deviceToken).when().get(PATH + path).then().statusCode(403);
            given().when().get(PATH + path).then().statusCode(401);
        }
        given().header("Authorization", "Bearer " + deviceToken).when().post(PATH + "/update").then()
                .statusCode(403);
        given().header("Authorization", "Bearer " + deviceToken).contentType("application/json").body(content())
                .when().put(PATH).then().statusCode(403);
    }
}
