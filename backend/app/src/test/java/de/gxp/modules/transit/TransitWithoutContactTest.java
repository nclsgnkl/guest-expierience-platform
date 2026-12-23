package de.gxp.modules.transit;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;

import java.util.Map;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import de.gxp.infrastructure.testsupport.ManagerFixtures;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** The shipped configuration names no contact, so the service is never asked. */
@QuarkusTest
class TransitWithoutContactTest {

    private static final String PATH = "/api/manager/modules/transit";

    @Inject
    EntityManager entityManager;

    @AfterEach
    void cleanUp() {
        QuarkusTransaction.requiringNew().run(() -> {
            entityManager.createNativeQuery("delete from module_content").executeUpdate();
            entityManager.createNativeQuery("delete from audit_entry where entity_id = 'transit'").executeUpdate();
        });
    }

    @Test
    void searchAndPreviewSayWhatIsMissing() {
        String token = ManagerFixtures.login();
        given().header("Authorization", "Bearer " + token).contentType("application/json")
                .body(Map.of("stop", Map.of("id", "s", "name", "Pentling Ortsmitte", "lat", 49, "lon", 12)))
                .when().put(PATH).then().statusCode(200);

        given().header("Authorization", "Bearer " + token).queryParam("query", "Ortsmitte")
                .when().get(PATH + "/stops")
                .then().statusCode(409).body("code", equalTo("transit-contact-missing"));
        given().header("Authorization", "Bearer " + token)
                .when().get(PATH + "/preview")
                .then().statusCode(409).body("code", equalTo("transit-contact-missing"));
    }
}
