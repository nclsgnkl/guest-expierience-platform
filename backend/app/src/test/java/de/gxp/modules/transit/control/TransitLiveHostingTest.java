package de.gxp.modules.transit.control;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;
import static org.junit.jupiter.api.Assertions.assertFalse;

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.logging.LogRecord;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import de.gxp.api.model.TransitModuleContentDto;
import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.LogSweep;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.MenuFixtures;
import de.gxp.modulespi.HomeWidget;
import de.gxp.modulespi.RoomPlaces;
import de.gxp.modulespi.WidgetField;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusMock;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.response.ValidatableResponse;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** What the core does around the live data of a module and its widgets, with the module's answer replaced. */
@QuarkusTest
class TransitLiveHostingTest {

    /** Stored content that a failure quotes. */
    private static final String SECRET = "Haltestelle-Fixture-88";

    @Inject
    EntityManager entityManager;

    @Inject
    TimetableLoader loader;

    private long roomId;
    private String deviceToken;

    @BeforeEach
    void seed() {
        roomId = ((Number) entityManager.createNativeQuery("select id from room where code = '1'")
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
        sql("delete from widget_config");
        sql("delete from stay where room_id = " + roomId);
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
        QuarkusMock.installMockForType(new TransitModuleControl(null, null, null, null, null) {
            @Override
            public Object liveData(TransitModuleContentDto content, Map<String, String> filter,
                    RoomPlaces places) {
                return Map.of("inTransaction", QuarkusTransaction.isActive());
            }
        }, TransitModuleControl.class);

        data().statusCode(200).body("inTransaction", equalTo(false));
    }

    private void chooseWidget() {
        sql("insert into widget_config (sort_index, module_key, widget_key) values (0, 'transit', 'departures')");
    }

    private ValidatableResponse widget() {
        return given().header("Authorization", "Bearer " + deviceToken)
                .when().get("/api/guest/widgets/transit/departures/data")
                .then();
    }

    /** The module with these widgets and this data for them. */
    private static void replaceWidget(Supplier<List<HomeWidget>> widgets,
            Function<TransitModuleContentDto, Object> data) {
        QuarkusMock.installMockForType(new TransitModuleControl(null, null, null, null, null) {
            @Override
            public List<HomeWidget> widgets() {
                return widgets.get();
            }

            @Override
            public List<WidgetField> widgetFields(TransitModuleContentDto content, String widget) {
                return List.of();
            }

            @Override
            public Object widgetData(TransitModuleContentDto content, String widget,
                    Map<String, List<String>> values) {
                return data.apply(content);
            }
        }, TransitModuleControl.class);
    }

    private static List<HomeWidget> departures() {
        return List.of(new HomeWidget("departures", Map.of("de", "Abfahrten", "en", "Departures"), true));
    }

    @Test
    void theWidgetIsAskedOutsideATransaction() {
        chooseWidget();
        replaceWidget(TransitLiveHostingTest::departures,
                content -> Map.of("inTransaction", QuarkusTransaction.isActive()));

        widget().statusCode(200).body("inTransaction", equalTo(false));
    }

    @Test
    void aFailingWidgetIsA503AndItsMessageReachesNeitherKioskNorLog() {
        chooseWidget();
        replaceWidget(TransitLiveHostingTest::departures, content -> {
            throw new IllegalStateException("cannot show " + content.getStops().getFirst().getName());
        });

        assertUnavailableAndUnquoted(this::widget);
    }

    @Test
    void aModuleFailingToOfferItsWidgetsLeavesTheHomeScreenWithoutThem() {
        chooseWidget();
        sql("insert into stay (room_id, display_name, check_in, check_out, status) values (" + roomId
                + ", 'Anna', now() - interval '1 hour', now() + interval '1 hour', 'BOOKED')");
        replaceWidget(() -> {
            throw new IllegalStateException();
        }, content -> Map.of());

        given().header("Authorization", "Bearer " + deviceToken).when().get("/api/guest/content")
                .then().statusCode(200)
                .body("home.widgets", hasSize(0))
                .body("home.headline", notNullValue())
                .body("menu.items.find { it.key == 'transit' }", notNullValue());
        widget().statusCode(404);
    }

    @Test
    void aFailingModuleIsA503AndItsMessageReachesNeitherKioskNorLog() {
        QuarkusMock.installMockForType(new TransitModuleControl(null, null, null, null, null) {
            @Override
            public Object liveData(TransitModuleContentDto content, Map<String, String> filter,
                    RoomPlaces places) {
                throw new IllegalStateException("cannot show " + content.getStops().getFirst().getName());
            }
        }, TransitModuleControl.class);

        assertUnavailableAndUnquoted(this::data);
    }

    private static void assertUnavailableAndUnquoted(Supplier<ValidatableResponse> request) {
        LogSweep logs = new LogSweep();
        logs.start();
        try {
            request.get().statusCode(503)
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
