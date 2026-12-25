package de.gxp.infrastructure.web;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.nullValue;

import org.junit.jupiter.api.Test;

import io.quarkus.test.junit.QuarkusTest;

@QuarkusTest
class ContentSecurityPolicyTest {

    @Test
    void theGuestAppAndTheApiCarryTheGuestPolicy() {
        for (String path : new String[] {"/", "/einstellungen", "/missing.png", "/api/guest/content"}) {
            expectPolicy(path, ContentSecurityPolicy.GUEST);
        }
    }

    @Test
    void theManagerAppCannotBeFramed() {
        for (String path : new String[] {"/manage", "/manage/", "/manage/rooms", "/manage/missing.js"}) {
            expectPolicy(path, ContentSecurityPolicy.MANAGER);
        }
    }

    @Test
    void swaggerStaysWithoutAPolicy() {
        given().when().get("/q/swagger-ui/")
                .then().statusCode(200)
                .header(ContentSecurityPolicy.HEADER, nullValue());
    }

    private static void expectPolicy(String path, String policy) {
        given().header("Accept", "text/html").redirects().follow(false)
                .when().get(path)
                .then().header(ContentSecurityPolicy.HEADER, equalTo(policy));
    }
}
