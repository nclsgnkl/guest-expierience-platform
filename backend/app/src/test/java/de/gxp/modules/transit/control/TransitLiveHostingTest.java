package de.gxp.modules.transit.control;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.not;
import static org.junit.jupiter.api.Assertions.assertFalse;

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.logging.LogRecord;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import de.gxp.api.model.TransitModuleContentDto;
import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.LogSweep;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.MenuFixtures;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusMock;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.response.ValidatableResponse;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** What the core does around a module's live data, with the module's answer replaced. */
@QuarkusTest
class TransitLiveHostingTest {

    /** Stored content that a failure quotes. */
    private static final String SECRET = "Haltestelle-Fixture-88";

    @Inject
    EntityManager entityManager;

    @Inject
    TimetableLoader loader;

    private String deviceToken;

    @BeforeEach
    void seed() {
        long roomId = ((Number) entityManager.createNativeQuery("select id from room where code = '1'")
                .getSingleResult()).longValue();
        deviceToken = DeviceFixtures.seedDevice(entityManager, roomId, "Transit-Kiosk");
        sql("update menu_item_config set enabled = true where room_id is null and menu_item_key = 'transit'");
        given().header("Authorization", "Bearer " + ManagerFixtures.login()).contentType("application/json")
                .body(Map.of("stops", List.of(Map.of("name", SECRET, "lat", 49, "lon", 12))))
                .when().put("/api/manager/modules/transit").then().statusCode(200);
    }

    @AfterEach
    void cleanUp() {
        // the stored stop started a load that fails; let it end before cleaning
        TransitTables.awaitIdle(loader);
        TransitTables.clear(entityManager);
        loader.forgetFailure();
        DeviceFixtures.deleteDevice(entityManager, deviceToken);
        sql("delete from module_content");
        sql("delete from audit_entry where entity_id = 'transit'");
        sql("delete from menu_item_config where menu_item_key = 'transit'");
        MenuFixtures.restoreCatalogueOptOut(entityManager);
    }

    private void sql(String statement) {
        QuarkusTransaction.requiringNew()
                .run(() -> entityManager.createNativeQuery(statement).executeUpdate());
    }

    private ValidatableResponse data() {
        return given().header("Authorization", "Bearer " + deviceToken)
                .when().get("/api/guest/modules/transit/data")
                .then();
    }

    @Test
    void theModuleIsAskedOutsideATransaction() {
        QuarkusMock.installMockForType(new TransitModuleControl(null, null, null, null) {
            @Override
            public Object liveData(TransitModuleContentDto content, Map<String, String> filter) {
                return Map.of("inTransaction", QuarkusTransaction.isActive());
            }
        }, TransitModuleControl.class);

        data().statusCode(200).body("inTransaction", equalTo(false));
    }

    @Test
    void aFailingModuleIsA503AndItsMessageReachesNeitherKioskNorLog() {
        QuarkusMock.installMockForType(new TransitModuleControl(null, null, null, null) {
            @Override
            public Object liveData(TransitModuleContentDto content, Map<String, String> filter) {
                throw new IllegalStateException("cannot show " + content.getStops().getFirst().getName());
            }
        }, TransitModuleControl.class);
        LogSweep logs = new LogSweep();
        logs.start();
        try {
            data().statusCode(503)
                    .body("code", equalTo("module-data-unavailable"))
                    .body(not(containsString(SECRET)));
        } finally {
            logs.stop();
        }

        assertFalse(logs.records().isEmpty(), "the failure is logged");
        for (LogRecord record : logs.records()) {
            String text = record.getMessage() + Arrays.toString(record.getParameters()) + record.getThrown();
            assertFalse(text.contains(SECRET), logs.describe());
        }
    }
}
