package de.gxp.security;

import static io.restassured.RestAssured.given;

import java.util.Map;

import org.junit.jupiter.api.Test;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;

/**
 * The operator's switch for the API documentation. A misspelled or renamed
 * Quarkus property would silently leave the docs on; this is the tripwire.
 */
@QuarkusTest
@TestProfile(OpenApiDisabledTest.ApiDocsOff.class)
class OpenApiDisabledTest {

    public static class ApiDocsOff implements QuarkusTestProfile {
        @Override
        public Map<String, String> getConfigOverrides() {
            // the variable compose passes, not the Quarkus properties behind it
            return Map.of("GXP_API_DOCS_ENABLED", "false");
        }
    }

    @Test
    void documentAndUiAnswer404WhenSwitchedOff() {
        given().when().get("/q/openapi").then().statusCode(404);
        given().when().get("/q/swagger-ui/").then().statusCode(404);
        given().when().get("/q/swagger-ui/index.html").then().statusCode(404);
    }

    @Test
    void applicationRoutesAreUnaffected() {
        given()
                .when().get("/api/system/ready")
                .then()
                .statusCode(200);
    }
}
