package de.gxp.stay;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.notNullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

import java.util.Map;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.response.Response;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/**
 * remove-update-channel T-14 (REQ-1013, REQ-1014, REQ-1016): proves, through
 * the real contract paths, that a stay running to {@code 9999-12-31} works
 * end to end — the "permanent stay" convention a single-apartment deployment
 * uses so every room reads as occupied without a weekly re-booking
 * (documented in {@code backend/README.md}, "Permanent stays"). Part C of
 * the feature is verification plus this test plus documentation; nothing
 * about {@code de.gxp.stay} changes.
 *
 * <p><b>The `Instant.MAX` cliff (Design §D10.2) — read this before touching
 * either date literal below.</b> {@code GuestContentVersion.fingerprintOf}
 * calls {@code stay.getCheckOut().toInstant().toEpochMilli()}, which throws
 * {@code ArithmeticException} on overflow. Postgres' {@code timestamptz}
 * accepts anything up to 294276 AD, far beyond the {@code long}-millisecond
 * range (~292 278 994 AD) that {@code toEpochMilli()} can hold — so a stay
 * written with a {@code checkOut} beyond that line would make EVERY
 * {@code GET /api/guest/content} for that room throw a 500, permanently,
 * with nothing anywhere validating the write. {@code 9999-12-31} sits about
 * four orders of magnitude inside the safe range (≈2.5 × 10^14 ms against
 * {@code Long.MAX} ≈ 9.2 × 10^18), so this test is nowhere near the cliff —
 * it proves the convention's value works, not the boundary itself. The
 * owner declined a code-level upper bound on {@code checkOut} on the
 * explicit basis that this is documented (Design §D10b) rather than
 * guarded: do not drop or thin this javadoc, and do not add a bound without
 * raising it as a new owner decision first.
 *
 * <p><b>Why {@code T00:00:00Z} and not {@code T23:59:59Z}</b> (Design
 * §D10.4): the property's timezone is {@code Europe/Berlin}
 * ({@code UTC+1} in December), so {@code 9999-12-31T00:00:00Z} renders as
 * {@code 31.12.9999, 01:00} local — still year 9999.
 * {@code 23:59:59Z} plus a positive offset would roll the local date into
 * year 10000, which still formats but prints a five-digit year and is not
 * what the convention intends.
 */
@QuarkusTest
class PermanentStayTest {

    private static final String DISPLAY_NAME = "Niclas & Lisa";
    private static final String CHECK_IN = "2000-01-01T00:00:00Z";
    private static final String CHECK_OUT = "9999-12-31T00:00:00Z";

    @Inject
    EntityManager entityManager;

    private String adminToken;
    private long roomId;
    private String deviceToken;
    private Integer stayId;
    private String originalProperty;

    @AfterEach
    void cleanUp() {
        // Non-negotiable (Design §D10.5): the suite shares one Dev Services
        // database, and a stray permanent stay would flip occupancy for
        // whatever class runs next (the MenuFixtures.restoreCatalogueOptOut
        // hazard, same class of problem).
        if (stayId != null) {
            given().header("Authorization", "Bearer " + adminToken)
                    .when().delete("/api/manager/stays/" + stayId)
                    .then().statusCode(204);
        }
        if (deviceToken != null) {
            DeviceFixtures.deleteDevice(entityManager, deviceToken);
        }
        if (roomId != 0) {
            given().header("Authorization", "Bearer " + adminToken)
                    .when().delete("/api/manager/rooms/" + roomId)
                    .then().statusCode(204);
        }
        if (originalProperty != null) {
            given().header("Authorization", "Bearer " + adminToken)
                    .contentType("application/json").body(originalProperty)
                    .when().put("/api/manager/property")
                    .then().statusCode(200);
        }
    }

    @Test
    @SuppressWarnings("unchecked")
    void aPermanentStayWorksEndToEnd() {
        adminToken = ManagerFixtures.login();

        // 1. a throwaway room (Design §D10.5 step 1)
        int createdRoomId = given().header("Authorization", "Bearer " + adminToken)
                .contentType("application/json")
                .body(Map.of("code", "PERMANENT-1", "displayName", "Dauerzimmer"))
                .when().post("/api/manager/rooms")
                .then().statusCode(201).extract().path("id");
        roomId = createdRoomId;

        // arrange a greeting that interpolates {stay.checkOut|…} — this test
        // does not rely on %dev seed content (it is %test, not %dev), per
        // Design §D10.5
        originalProperty = given().header("Authorization", "Bearer " + adminToken)
                .when().get("/api/manager/property")
                .then().statusCode(200).extract().asString();
        Map<String, Object> property = given().header("Authorization", "Bearer " + adminToken)
                .when().get("/api/manager/property")
                .then().statusCode(200).extract().jsonPath().getMap("$");
        ((Map<String, Object>) property.get("headline")).put("de",
                "Willkommen, {stay.displayName}! Bis {stay.checkOut|date}, {stay.checkOut|time} Uhr.");
        given().header("Authorization", "Bearer " + adminToken)
                .contentType("application/json").body(property)
                .when().put("/api/manager/property")
                .then().statusCode(200);

        // 2. POST /api/manager/stays, 2000-01-01 -> 9999-12-31, and the
        // round-tripped checkOut is byte-identical to what was sent
        Response created = given().header("Authorization", "Bearer " + adminToken)
                .contentType("application/json")
                .body(Map.of("roomId", roomId, "displayName", DISPLAY_NAME,
                        "checkIn", CHECK_IN, "checkOut", CHECK_OUT, "status", "BOOKED"))
                .when().post("/api/manager/stays")
                .then().statusCode(201).extract().response();
        stayId = created.path("id");
        assertEquals(CHECK_OUT, created.path("checkOut"), "checkOut must round-trip byte-identical");

        // 3. GET /api/manager/stays/{id} — same value after a DB round trip
        given().header("Authorization", "Bearer " + adminToken)
                .when().get("/api/manager/stays/" + stayId)
                .then().statusCode(200)
                .body("checkOut", equalTo(CHECK_OUT))
                .body("displayName", equalTo(DISPLAY_NAME));

        // 4. seed a device for the room (hash-only insert, the documented
        // convention for suites outside de.gxp.device)
        deviceToken = DeviceFixtures.seedDevice(entityManager, roomId, "Permanent-Kiosk");

        // 5. GET /api/guest/content — OCCUPIED, home present, strong ETag,
        // and the resolved check-out text actually contains the far-future
        // year (proving TemplateControl's formatter, not just the column).
        // Principle 3: assert on the response body only, never a log.
        Response content = given().header("Authorization", "Bearer " + deviceToken)
                .when().get("/api/guest/content")
                .then().statusCode(200)
                .body("occupancy", equalTo("OCCUPIED"))
                .body("stayEndsAt", equalTo(CHECK_OUT))
                .body("home", notNullValue())
                .body("home.headline.de", containsString("9999"))
                .extract().response();
        String etag = content.header("ETag");
        assertNotNull(etag, "a strong ETag must be present");

        // 6. If-None-Match replay -> 304
        given().header("Authorization", "Bearer " + deviceToken)
                .header("If-None-Match", etag)
                .when().get("/api/guest/content")
                .then().statusCode(304);

        // 7. PUT /api/guest/preferences succeeds — NOT 409 room-vacant
        given().header("Authorization", "Bearer " + deviceToken)
                .contentType("application/json")
                .body(Map.of("stayKey", content.path("stayKey"), "language", "en", "appearance", "dark"))
                .when().put("/api/guest/preferences")
                .then().statusCode(204);

        // 8. a second, overlapping stay for the same room -> 409 stay-overlap
        // (Design §D10.3: the permanent stay blocks every other non-cancelled
        // stay of the room — pinned as behaviour, not discovered as a
        // surprise)
        given().header("Authorization", "Bearer " + adminToken)
                .contentType("application/json")
                .body(Map.of("roomId", roomId, "displayName", "Someone Else",
                        "checkIn", "2026-01-01T00:00:00Z", "checkOut", "2026-01-08T00:00:00Z",
                        "status", "BOOKED"))
                .when().post("/api/manager/stays")
                .then().statusCode(409)
                .body("code", equalTo("stay-overlap"));
    }
}
