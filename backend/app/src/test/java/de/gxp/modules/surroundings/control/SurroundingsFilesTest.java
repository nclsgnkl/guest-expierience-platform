package de.gxp.modules.surroundings.control;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.allOf;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.zip.GZIPOutputStream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import de.gxp.api.model.SurroundingsModuleContentDto;
import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.LogSweep;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.MenuFixtures;
import de.gxp.modulespi.ModuleFile;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusMock;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.response.ValidatableResponse;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** The images and map tiles guests may fetch, and what the core does around them. */
@QuarkusTest
class SurroundingsFilesTest {

    private static final String PATH = "/api/manager/modules/surroundings";
    private static final String GUEST = "menu.items.find { it.key == 'surroundings' }.module";
    private static final MapArea AREA = MapArea.around(50, 10);
    private static final byte[] TILE = "a vector tile".getBytes();

    @Inject
    EntityManager entityManager;

    @Inject
    AreaStore store;

    private String token;
    private String deviceToken;
    private long roomId;

    @BeforeEach
    void seed() {
        SurroundingsTables.clear(entityManager);
        token = ManagerFixtures.login();
        roomId = ((Number) entityManager.createNativeQuery("select id from room where code = '1'")
                .getSingleResult()).longValue();
        deviceToken = DeviceFixtures.seedDevice(entityManager, roomId, "Surroundings-Kiosk");
    }

    @AfterEach
    void cleanUp() {
        sql("delete from module_content");
        sql("delete from asset where kind = 'PLACE'");
        SurroundingsTables.clear(entityManager);
        DeviceFixtures.deleteDevice(entityManager, deviceToken);
        MenuFixtures.resetPropertyConfig(entityManager);
        sql("delete from menu_item_config where room_id = " + roomId);
        sql("delete from audit_entry where entity in ('asset', 'module-content')");
    }

    private void sql(String statement) {
        QuarkusTransaction.requiringNew()
                .run(() -> entityManager.createNativeQuery(statement).executeUpdate());
    }

    private static Map<String, Object> content(double lat, List<Integer> adopted, List<Integer> own) {
        Map<String, Object> content = new HashMap<>();
        content.put("position", Map.of("lat", lat, "lon", 10));
        content.put("automaticUpdates", false);
        content.put("adoptedPlaces", List.of(Map.of("place", "node/1", "extras", Map.of("images", adopted))));
        content.put("ownPlaces", List.of(Map.of("name", "Museum", "category", "culture", "lat", 48, "lon", 11,
                "extras", Map.of("images", own))));
        return content;
    }

    private ValidatableResponse put(Map<String, Object> content) {
        return given().header("Authorization", "Bearer " + token).contentType("application/json").body(content)
                .when().put(PATH).then();
    }

    private ValidatableResponse delete(int image) {
        return given().header("Authorization", "Bearer " + token)
                .when().delete("/api/manager/assets/" + image).then();
    }

    private ValidatableResponse guest(String path) {
        return given().header("Authorization", "Bearer " + deviceToken).urlEncodingEnabled(false)
                .when().get("/api/guest" + path).then();
    }

    private void places(Set<String> kept, String... ids) {
        store.started(AreaPart.PLACES, AREA, false);
        store.replacePlaces(AREA, "test", List.of(ids).stream().map(id -> new Place(id, "Krone " + id,
                PlaceCategory.CAFES, 50.01, 10, null, null, null)).toList(), () -> kept);
    }

    /** @return the version the guest view names */
    private String map(String build) {
        byte[] packed = gzip(TILE);
        try {
            Path file = Files.createTempFile("test", ".tiles");
            try {
                Files.write(file, packed);
                store.started(AreaPart.MAP, AREA, false);
                store.replaceMap(AREA, build, new TileFile(file, List.of(new Pmtiles.Found(new Tile(14, 8646, 5552),
                        new ByteRange(0, packed.length)))));
            } finally {
                Files.delete(file);
            }
        } catch (IOException | LoadException e) {
            throw new AssertionError(e);
        }
        return mapVersion();
    }

    private String mapVersion() {
        return guest("/content").statusCode(200).extract().path(GUEST + ".mapVersion");
    }

    private static byte[] gzip(byte[] data) {
        ByteArrayOutputStream packed = new ByteArrayOutputStream();
        try (GZIPOutputStream out = new GZIPOutputStream(packed)) {
            out.write(data);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return packed.toByteArray();
    }

    private static String file(String version, String name) {
        return "/modules/surroundings/files/" + version + "/" + name;
    }

    @Test
    void guestsFetchTheImagesTheySeeAndNoOther() {
        int adopted = PlaceImages.upload(token);
        int own = PlaceImages.upload(token);
        int unused = PlaceImages.upload(token);
        places(Set.of(), "node/1");
        put(content(50, List.of(adopted), List.of(own))).statusCode(200);

        guest("/assets/" + adopted).statusCode(200).contentType("image/png")
                .header("Cache-Control", allOf(containsString("private"), containsString("max-age=2592000")));
        guest("/assets/" + own).statusCode(200);
        String unknown = guest("/assets/999999999").statusCode(404).extract().asString();
        assertEquals(unknown, guest("/assets/" + unused).statusCode(404).extract().asString());

        Map<String, Object> without = content(50, List.of(), List.of(own));
        without.remove("adoptedPlaces");
        put(without).statusCode(200);
        assertEquals(unknown, guest("/assets/" + adopted).statusCode(404).extract().asString());

        sql("insert into menu_item_config (menu_item_key, room_id, enabled) values ('surroundings', " + roomId
                + ", false)");
        assertEquals(unknown, guest("/assets/" + own).statusCode(404).extract().asString());
    }

    @Test
    void withoutAPositionGuestsSeeNoImage() {
        int own = PlaceImages.upload(token);
        Map<String, Object> content = content(50, List.of(), List.of(own));
        content.remove("position");
        put(content).statusCode(200);

        guest("/assets/" + own).statusCode(404);
    }

    @Test
    void contentNamesOnlyImagesOfPlacesThatExist() {
        int own = PlaceImages.upload(token);
        put(content(50, List.of(), List.of(own))).statusCode(200);
        int artwork = PlaceImages.upload(token, "ARTWORK");
        try {
            put(content(50, List.of(artwork), List.of())).statusCode(400)
                    .body("code", equalTo("asset-kind-mismatch"))
                    .body("details.reference", contains(String.valueOf(artwork)));
            put(content(50, List.of(), List.of(999999999, own))).statusCode(400)
                    .body("code", equalTo("unknown-asset")).body("details.reference", contains("999999999"));
        } finally {
            delete(artwork).statusCode(204);
        }
        given().header("Authorization", "Bearer " + token).when().get(PATH).then()
                .body("ownPlaces[0].extras.images", contains(own));
        delete(own).statusCode(409);
    }

    @Test
    void anImageInUseCannotBeDeletedNotEvenThatOfAVanishedPlace() {
        int adopted = PlaceImages.upload(token);
        int own = PlaceImages.upload(token);
        places(Set.of(), "node/1");
        put(content(50, List.of(adopted), List.of(own))).statusCode(200);
        places(Set.of(), "node/2");

        given().header("Authorization", "Bearer " + token).when().get("/api/manager/assets").then().statusCode(200)
                .body("find { it.id == " + own + " }.uses.place", contains("MODULE"))
                .body("find { it.id == " + own + " }.uses[0].module", equalTo("surroundings"))
                .body("find { it.id == " + own + " }.uses[0].moduleLabel.en", equalTo("Nearby"));
        for (int image : List.of(adopted, own)) {
            delete(image).statusCode(409).body("code", equalTo("asset-in-use"))
                    .body("details.reference", contains("module surroundings"));
        }
        // whatever became of the content: what it names stays
        sql("update module_content set schema_version = 99");
        delete(adopted).statusCode(409);

        put(content(50, List.of(), List.of(own))).statusCode(200);
        delete(adopted).statusCode(204);
        delete(own).statusCode(409);
    }

    @Test
    void aTileIsSentPackedForOneKioskToKeep() {
        put(content(50, List.of(), List.of())).statusCode(200);
        String version = map("one");

        byte[] received = guest(file(version, "14-8646-5552")).statusCode(200)
                .contentType("application/vnd.mapbox-vector-tile")
                .header("Content-Encoding", "gzip")
                .header("Cache-Control", allOf(containsString("private"), containsString("max-age=2592000"),
                        not(containsString("public"))))
                .extract().asByteArray();
        assertArrayEquals(TILE, received);
    }

    @Test
    void anOldVersionIsGoneWithTheMapAndWithThePosition() {
        put(content(50, List.of(), List.of())).statusCode(200);
        String old = map("one");
        String current = map("two");
        assertNotEquals(old, current);
        guest(file(old, "14-8646-5552")).statusCode(404);
        guest(file(current, "14-8646-5552")).statusCode(200);

        put(content(53, List.of(), List.of())).statusCode(200);
        assertEquals(null, mapVersion());
        guest(file(current, "14-8646-5552")).statusCode(404);

        put(content(50, List.of(), List.of())).statusCode(200);
        guest(file(current, "14-8646-5552")).statusCode(200);
        sql("delete from module_content");
        guest(file(current, "14-8646-5552")).statusCode(404);
    }

    /** A backup leaves the tiles out and keeps the rest. */
    @Test
    void afterARestoreThereIsNoMapButThePlacesWithTheirDate() {
        put(content(50, List.of(), List.of())).statusCode(200);
        places(Set.of(), "node/1");
        String before = map("one");
        sql("delete from surroundings_tile");

        assertEquals(null, mapVersion());
        guest(file(before, "14-8646-5552")).statusCode(404);
        guest("/modules/surroundings/data").statusCode(200).body("places.id", hasItem("node/1"))
                .body("loadedAt", notNullValue());
        given().header("Authorization", "Bearer " + token).when().get(PATH + "/state").then()
                .body("map.state", equalTo("never-loaded")).body("map.loadedAt", nullValue())
                .body("map.matchesPosition", equalTo(false))
                .body("places.state", equalTo("finished")).body("places.loadedAt", notNullValue());

        guest(file(map("one"), "14-8646-5552")).statusCode(200);
    }

    @ParameterizedTest
    @ValueSource(strings = { "14-1-1", "14-8646-5552.mvt", "99-8646-5552", "14-99999999-5552", "14-999999999999-1",
            "-14-8646-5552", "14%2F8646%2F5552", "..", "%2E%2E", "..%2F..%2Fcontent", "%00", "x'or'1", "%20" })
    void whateverIsNoTileIsTheSame404AndKeptNowhere(String name) {
        put(content(50, List.of(), List.of())).statusCode(200);
        String version = map("one");

        guest(file(version, name)).statusCode(404).header("Cache-Control", nullValue());
    }

    @Test
    void everyReasonForNoFileLooksTheSame() {
        put(content(50, List.of(), List.of())).statusCode(200);
        String version = map("one");
        String missing = guest(file(version, "14-1-1")).statusCode(404)
                .body("code", equalTo("module-file-not-found")).extract().asString();

        for (String path : List.of(file("x", "14-8646-5552"), file("a%2Fb", "14-8646-5552"),
                "/modules/wlan/files/" + version + "/14-8646-5552", "/modules/none/files/" + version + "/14-8646-5552")) {
            assertEquals(missing, guest(path).statusCode(404).extract().asString(), path);
        }
        sql("insert into menu_item_config (menu_item_key, room_id, enabled) values ('surroundings', " + roomId
                + ", false)");
        assertEquals(missing, guest(file(version, "14-8646-5552")).statusCode(404).extract().asString());
    }

    @Test
    void onlyAPairedDeviceGetsFiles() {
        put(content(50, List.of(), List.of())).statusCode(200);
        String path = "/api/guest" + file(map("one"), "14-8646-5552");

        given().when().get(path).then().statusCode(401);
        given().header("Authorization", "Bearer unknown").when().get(path).then().statusCode(401);
        given().queryParam("token", deviceToken).when().get(path).then().statusCode(401);
        given().header("Authorization", "Bearer " + token).when().get(path).then().statusCode(403);
        sql("update device set revoked_at = now()");
        guest(file(mapVersionStored(), "14-8646-5552")).statusCode(401);
    }

    private String mapVersionStored() {
        return Long.toString(store.state(AreaPart.MAP).loadedAt().toEpochMilli(), Character.MAX_RADIX);
    }

    @Test
    void aFailingModuleReachesNeitherKioskNorLogWithItsMessage() {
        int own = PlaceImages.upload(token);
        put(content(50, List.of(), List.of(own))).statusCode(200);
        QuarkusMock.installMockForType(new SurroundingsModuleControl(null, null, null, null, null, null, null) {
            @Override
            public ModuleFile file(SurroundingsModuleContentDto content, String version, String name) {
                throw new IllegalStateException("Museum " + name);
            }

            @Override
            public Set<Long> guestImages(SurroundingsModuleContentDto content) {
                throw new IllegalStateException("Museum");
            }
        }, SurroundingsModuleControl.class);
        LogSweep logs = new LogSweep();
        logs.start();
        try {
            guest(file("x", "14-8646-5552")).statusCode(503).body("code", equalTo("module-data-unavailable"));
            guest("/assets/" + own).statusCode(404);
        } finally {
            logs.stop();
        }
        assertFalse(logs.describe().contains("Museum"), logs.describe());
        assertFalse(logs.describe().contains(deviceToken), logs.describe());
    }
}
