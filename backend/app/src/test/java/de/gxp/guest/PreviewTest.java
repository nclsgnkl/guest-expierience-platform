package de.gxp.guest;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

import javax.imageio.ImageIO;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.MenuFixtures;
import de.gxp.infrastructure.testsupport.PreviewFixtures;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.path.json.JsonPath;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/**
 * What a manager sees through a preview, next to a kiosk of the same room. What it is refused:
 * {@code ContractSecuredOperationsDeniedTest}; how it ends: {@code PreviewSessionTest}.
 */
@QuarkusTest
class PreviewTest {

    private static final String WIDGET = "/api/guest/widgets/transit/departures/";
    private static final String HEADLINE = "home.headline.de";

    @Inject
    EntityManager entityManager;

    private String manager;
    private long room;
    private long otherRoom;
    private long artwork;
    private String device;

    @BeforeEach
    void seed() throws IOException {
        manager = ManagerFixtures.login();
        artwork = given().header("Authorization", "Bearer " + manager).contentType("image/png").body(png())
                .when().post("/api/manager/assets?kind=ARTWORK")
                .then().statusCode(201).extract().jsonPath().getLong("id");
        room = room("preview-a", artwork);
        otherRoom = room("preview-b", null);
        device = DeviceFixtures.seedDevice(entityManager, room, "Preview-Kiosk");
        MenuFixtures.enableTransit(entityManager);
        sql("insert into module_content (menu_item_key, schema_version, content) values ('transit', 1,"
                + " '{\"stops\": [{\"name\": \"Markt\", \"lat\": 49, \"lon\": 12},"
                + " {\"name\": \"Hafen\", \"lat\": 50, \"lon\": 12}]}')");
        given().header("Authorization", "Bearer " + manager).contentType("application/json")
                .body(List.of(Map.of("module", "transit", "widget", "departures")))
                .when().put("/api/manager/widgets").then().statusCode(200);
    }

    @AfterEach
    void cleanUp() {
        DeviceFixtures.deleteDevice(entityManager, device);
        sql("delete from widget_config");
        sql("delete from module_content");
        sql("delete from stay where room_id in (" + room + ", " + otherRoom + ")");
        sql("delete from room where id in (" + room + ", " + otherRoom + ")");
        sql("delete from asset where id = " + artwork);
        MenuFixtures.resetPropertyConfig(entityManager);
    }

    @Test
    void showsWhatTheKioskOfTheRoomShows() {
        stay(room, "Familie Berger");
        String preview = PreviewFixtures.request(manager, room, true).statusCode(200)
                .body("currentGuest", equalTo("Familie Berger")).extract().path("token");

        Map<String, Object> onKiosk = PreviewFixtures.content(device).statusCode(200).extract().path("$");
        Map<String, Object> onPreview = PreviewFixtures.content(preview).statusCode(200).extract().path("$");

        Object key = onKiosk.remove("stayKey");
        assertNotEquals(key, onPreview.remove("stayKey"), "a manager never learns the key of a stay");
        assertEquals(onKiosk, onPreview);
        for (String path : List.of("/api/guest/assets/" + artwork, "/api/guest/modules/transit/data",
                WIDGET + "data", WIDGET + "settings")) {
            PreviewFixtures.get(preview, path).statusCode(200);
        }
    }

    @Test
    void neverShowsAnotherRoom() {
        stay(otherRoom, "Gast nebenan");
        String preview = PreviewFixtures.start(manager, room, true);

        given().header("Authorization", "Bearer " + preview).queryParam("roomId", otherRoom)
                .when().get("/api/guest/content").then().statusCode(200)
                .body("room.code", equalTo("preview-a"))
                .body("guestDisplayName", not(equalTo("Gast nebenan")));

        String next = PreviewFixtures.start(manager, otherRoom, false);
        PreviewFixtures.content(preview).statusCode(401);
        PreviewFixtures.content(next).statusCode(200).body("room.code", equalTo("preview-b"));
        PreviewFixtures.get(next, "/api/guest/assets/" + artwork).statusCode(404);
    }

    @Test
    void aVacantRoomShowsStandby() {
        String preview = PreviewFixtures.request(manager, room, false).statusCode(200)
                .body("currentGuest", nullValue()).extract().path("token");

        PreviewFixtures.content(preview).statusCode(200)
                .body("occupancy", equalTo("VACANT")).body("home", nullValue());
        PreviewFixtures.get(preview, WIDGET + "settings").statusCode(409);
    }

    @Test
    void anExampleGuestStandsInForNobodyAndLeavesNoTrace() {
        List<Long> before = traces();
        String preview = PreviewFixtures.start(manager, room, true);

        JsonPath content = PreviewFixtures.content(preview).statusCode(200)
                .body("occupancy", equalTo("OCCUPIED"))
                .body("guestDisplayName", equalTo("Familie Beispiel"))
                .body("stayKey", notNullValue())
                .body(HEADLINE, not(containsString("{")))
                .extract().jsonPath();
        PreviewFixtures.get(preview, WIDGET + "data").statusCode(200).body("stop", equalTo("Markt"));
        PreviewFixtures.get(preview, WIDGET + "settings").statusCode(200);
        assertEquals(content.getString("stayKey"),
                PreviewFixtures.content(preview).extract().path("stayKey"), "the same stay with every answer");

        assertEquals(before, traces());
        PreviewFixtures.content(device).statusCode(200).body("occupancy", equalTo("VACANT"));
    }

    @Test
    void theExampleGuestGivesWayToOneWhoArrives() {
        String preview = PreviewFixtures.start(manager, room, true);
        String etag = PreviewFixtures.content(preview).extract().header("ETag");

        stay(room, "Anna");

        given().header("Authorization", "Bearer " + preview).header("If-None-Match", etag)
                .when().get("/api/guest/content").then().statusCode(200)
                .body("guestDisplayName", equalTo("Anna"));
    }

    /** One browser may hold both: its cache must not hand one the answer for the other. */
    @Test
    void aKioskAndAPreviewNeverShareAStoredAnswer() {
        stay(room, "Anna");
        String etag = PreviewFixtures.content(device).extract().header("ETag");

        given().header("Authorization", "Bearer " + PreviewFixtures.start(manager, room, false))
                .header("If-None-Match", etag)
                .when().get("/api/guest/content").then().statusCode(200);
    }

    @Test
    void thereIsNoPreviewOfARoomThatDoesNotExist() {
        PreviewFixtures.request(manager, 999_999, false).statusCode(404).body("code", equalTo("unknown-room"));
    }

    /** Whatever a preview could leave behind: stays, devices, when they reported, audit entries. */
    private List<Long> traces() {
        return List.of(count("stay"), count("device"), count("device where last_seen_at is not null"),
                count("audit_entry"), count("guest_widget_settings"));
    }

    private long count(String rows) {
        return ((Number) entityManager.createNativeQuery("select count(*) from " + rows).getSingleResult())
                .longValue();
    }

    private long room(String code, Long artworkId) {
        Map<String, Object> room = artworkId == null
                ? Map.of("code", code, "displayName", code)
                : Map.of("code", code, "displayName", code, "artworkAssetId", artworkId);
        return given().header("Authorization", "Bearer " + manager).contentType("application/json").body(room)
                .when().post("/api/manager/rooms")
                .then().statusCode(201).extract().jsonPath().getLong("id");
    }

    private void stay(long roomId, String guest) {
        given().header("Authorization", "Bearer " + manager).contentType("application/json")
                .body(Map.of("roomId", roomId, "displayName", guest, "status", "BOOKED",
                        "checkIn", OffsetDateTime.now().minusHours(1).toString(),
                        "checkOut", OffsetDateTime.now().plusHours(3).toString()))
                .when().post("/api/manager/stays").then().statusCode(201);
    }

    private void sql(String statement) {
        QuarkusTransaction.requiringNew()
                .run(() -> entityManager.createNativeQuery(statement).executeUpdate());
    }

    private static byte[] png() throws IOException {
        try (ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            ImageIO.write(new BufferedImage(8, 8, BufferedImage.TYPE_INT_RGB), "png", out);
            return out.toByteArray();
        }
    }
}
