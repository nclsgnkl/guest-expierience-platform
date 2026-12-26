package de.gxp.infrastructure.testsupport;

import static io.restassured.RestAssured.given;

import java.util.Map;

import io.restassured.response.ValidatableResponse;

/** Test-only: a manager's look at the guest screen of a room. */
public final class PreviewFixtures {

    private PreviewFixtures() {
    }

    /** Returns the preview token. */
    public static String start(String managerToken, long roomId, boolean exampleGuest) {
        return request(managerToken, roomId, exampleGuest).statusCode(200).extract().path("token");
    }

    /** The id of the room that every test database begins with. */
    public static long firstRoom(String managerToken) {
        return get(managerToken, "/api/manager/rooms").statusCode(200)
                .extract().jsonPath().getLong("find { it.code == '1' }.id");
    }

    public static ValidatableResponse request(String managerToken, long roomId, boolean exampleGuest) {
        return given().header("Authorization", "Bearer " + managerToken)
                .contentType("application/json").body(Map.of("exampleGuest", exampleGuest))
                .when().post("/api/manager/rooms/" + roomId + "/preview").then();
    }

    public static ValidatableResponse content(String token) {
        return get(token, "/api/guest/content");
    }

    public static ValidatableResponse get(String token, String path) {
        return given().header("Authorization", "Bearer " + token).when().get(path).then();
    }
}
