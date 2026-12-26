package de.gxp.infrastructure.web;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.junit.jupiter.api.Assertions.assertTrue;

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
    void onlyTheBoxItselfFramesTheGuestAppAndNobodyAnythingElse() {
        assertTrue(ContentSecurityPolicy.GUEST.contains("frame-ancestors 'self'"));
        assertTrue(ContentSecurityPolicy.MANAGER.contains("frame-src 'self'"));
        for (String policy : new String[] {ContentSecurityPolicy.MANAGER, ContentSecurityPolicy.API_DOCS}) {
            assertTrue(policy.contains("frame-ancestors 'none'"));
        }
    }

    @Test
    void theManagerAppCarriesItsOwnPolicy() {
        for (String path : new String[] {"/manage", "/manage/", "/manage/rooms", "/manage/missing.js"}) {
            expectPolicy(path, ContentSecurityPolicy.MANAGER);
        }
    }

    @Test
    void swaggerMayRunItsInlineScripts() {
        given().when().get("/q/swagger-ui/")
                .then().statusCode(200)
                .header(ContentSecurityPolicy.HEADER, equalTo(ContentSecurityPolicy.API_DOCS));
    }

    private static void expectPolicy(String path, String policy) {
        given().header("Accept", "text/html").redirects().follow(false)
                .when().get(path)
                .then().header(ContentSecurityPolicy.HEADER, equalTo(policy));
    }
}
