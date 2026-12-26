package de.gxp.security;

import static io.restassured.RestAssured.given;

import org.junit.jupiter.api.Test;

import io.quarkus.test.junit.QuarkusTest;

/**
 * The API documentation is off unless the operator asks for it. A misspelled or renamed
 * Quarkus property would silently leave it on; this is the tripwire.
 */
@QuarkusTest
class OpenApiDisabledTest {

    @Test
    void documentAndUiAnswer404ByDefault() {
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
