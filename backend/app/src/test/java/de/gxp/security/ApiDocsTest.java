package de.gxp.security;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.notNullValue;

import org.junit.jupiter.api.Test;

import io.quarkus.test.junit.QuarkusTest;

/** What Swagger UI is given by default: the contract itself, readable without a token. */
@QuarkusTest
class ApiDocsTest {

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
                .body("components.schemas.InfoModuleContentDto.properties.rows.type", equalTo("array"))
                .body("components.schemas.GuestMenuItem.properties.key.type", equalTo("string"))
                .body("components.schemas.InfoModuleRowDto", notNullValue());
    }

    @Test
    void swaggerUiIsServedAndAsksNoExternalValidator() {
        given().when().get("/q/swagger-ui/")
                .then().statusCode(200)
                .body(containsString("swagger-ui-bundle"));
        given().when().get("/q/swagger-ui/index.html")
                .then().statusCode(200)
                .body(containsString("validatorUrl: 'none'"));
    }
}
