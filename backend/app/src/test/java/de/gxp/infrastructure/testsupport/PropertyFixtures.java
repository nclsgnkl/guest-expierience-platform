package de.gxp.infrastructure.testsupport;

import static io.restassured.RestAssured.given;

import java.util.List;
import java.util.Map;

import io.restassured.path.json.JsonPath;

public final class PropertyFixtures {

    private PropertyFixtures() {
    }

    /** Runs {@code test} while the property offers only light and dark, and restores it. */
    public static void withoutSystemAppearance(String token, Runnable test) {
        String original = given().header("Authorization", "Bearer " + token)
                .when().get("/api/manager/property")
                .then().statusCode(200).extract().asString();
        Map<String, Object> property = JsonPath.from(original).getMap("$");
        property.put("appearances", List.of(
                Map.of("mode", "light", "icon", "phosphorSun"),
                Map.of("mode", "dark", "icon", "phosphorMoon")));
        put(token, property);
        try {
            test.run();
        } finally {
            put(token, original);
        }
    }

    private static void put(String token, Object property) {
        given().header("Authorization", "Bearer " + token)
                .contentType("application/json").body(property)
                .when().put("/api/manager/property")
                .then().statusCode(200);
    }
}
