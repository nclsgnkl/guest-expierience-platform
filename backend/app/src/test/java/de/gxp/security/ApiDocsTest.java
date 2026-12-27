package de.gxp.security;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.notNullValue;

import java.util.Map;

import org.junit.jupiter.api.Test;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;

/** What Swagger UI is given once the operator turns it on: the contract itself, readable without a token. */
@QuarkusTest
@TestProfile(ApiDocsTest.ApiDocsOn.class)
class ApiDocsTest {

    public static class ApiDocsOn implements QuarkusTestProfile {
        @Override
        public Map<String, String> getConfigOverrides() {
            // the variable compose passes, not the properties behind it
            return Map.of("GXP_API_DOCS_ENABLED", "true");
        }
    }

    @Test
    void theServedDocumentIsTheBundledContract() {
        given().accept("application/json")
                .when().get("/q/openapi")
                .then().statusCode(200)
                .body("info.title", equalTo("Guest Experience Platform API"))
                .body("components.securitySchemes.bearerAuth.scheme", equalTo("bearer"))
                // a path kept in a module fragment, resolved
                .body("paths.'/api/manager/modules/info'.put.operationId",
                        equalTo("updateInfoModuleContent"))
                // the 3.1 types survive the bundling
                .body("components.schemas.InfoModuleContentDto.properties.topics.type", equalTo("array"))
                .body("components.schemas.GuestMenuItem.properties.key.type", equalTo("string"))
                .body("components.schemas.InfoModuleRowDto", notNullValue());
    }

    @Test
    void swaggerUiIsServedAndAsksNoExternalValidator() {
        given().when().get("/q/swagger-ui/")
                .then().statusCode(200)
                // its inline scripts would not run under the policy of the apps
                .header("Content-Security-Policy", equalTo("frame-ancestors 'none'"))
                .body(containsString("swagger-ui-bundle"));
        given().when().get("/q/swagger-ui/index.html")
                .then().statusCode(200)
                .body(containsString("validatorUrl: 'none'"));
    }
}
