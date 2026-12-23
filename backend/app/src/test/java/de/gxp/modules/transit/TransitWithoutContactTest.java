package de.gxp.modules.transit;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;

import java.util.Map;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.MenuFixtures;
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

    private String deviceToken;

    @AfterEach
    void cleanUp() {
        if (deviceToken != null) {
            DeviceFixtures.deleteDevice(entityManager, deviceToken);
            QuarkusTransaction.requiringNew().run(() -> entityManager
                    .createNativeQuery("delete from menu_item_config where menu_item_key = 'transit'")
                    .executeUpdate());
            MenuFixtures.restoreCatalogueOptOut(entityManager);
        }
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

        // the kiosk is told there is nothing, not why
        long roomId = ((Number) entityManager.createNativeQuery("select id from room where code = '1'")
                .getSingleResult()).longValue();
        deviceToken = DeviceFixtures.seedDevice(entityManager, roomId, "Transit-Kiosk");
        QuarkusTransaction.requiringNew().run(() -> entityManager
                .createNativeQuery("update menu_item_config set enabled = true"
                        + " where room_id is null and menu_item_key = 'transit'")
                .executeUpdate());
        given().header("Authorization", "Bearer " + deviceToken)
                .when().get("/api/guest/modules/transit/data")
                .then().statusCode(200)
                .body("serverTime", notNullValue())
                .body("asOf", nullValue())
                .body("departures", hasSize(0));
    }
}
