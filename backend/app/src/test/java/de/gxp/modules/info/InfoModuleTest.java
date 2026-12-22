package de.gxp.modules.info;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasSize;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.response.Response;
import io.restassured.specification.RequestSpecification;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** Maintaining the {@code info} content through the manager API. */
@QuarkusTest
class InfoModuleTest {

    private static final String PATH = "/api/manager/modules/info";
    private static final String SECRET = "Tuercode-Fixture-4711";

    @Inject
    EntityManager entityManager;

    private String token;
    private long auditMark;

    @BeforeEach
    void login() {
        token = ManagerFixtures.login();
        auditMark = ((Number) entityManager.createNativeQuery("select coalesce(max(id), 0) from audit_entry")
                .getSingleResult()).longValue();
    }

    @AfterEach
    void cleanUp() {
        QuarkusTransaction.requiringNew().run(() -> {
            entityManager.createNativeQuery("delete from module_content").executeUpdate();
            entityManager.createNativeQuery("delete from audit_entry where id > :mark")
                    .setParameter("mark", auditMark).executeUpdate();
        });
    }

    private RequestSpecification admin() {
        return given().header("Authorization", "Bearer " + token).contentType("application/json");
    }

    private static Map<String, Object> row(String label, String value) {
        return Map.of("label", Map.of("de", label), "value", Map.of("de", value));
    }

    @Test
    void theStoredContentIsReadBackRawAndReplacedAsAWhole() {
        admin().when().get(PATH).then().statusCode(200).body("rows", hasSize(0));

        admin().body(Map.of("rows", List.of(row("Gast", "{stay.displayName}"), row("Code", SECRET))))
                .when().put(PATH).then().statusCode(200);
        admin().when().get(PATH).then().statusCode(200)
                .body("rows", hasSize(2))
                .body("rows[0].value.de", equalTo("{stay.displayName}"));

        admin().body(Map.of("rows", List.of(row("Neu", "x".repeat(240)))))
                .when().put(PATH).then().statusCode(200);
        admin().when().get(PATH).then().statusCode(200)
                .body("rows", hasSize(1))
                .body("rows[0].label.de", equalTo("Neu"));
    }

    static Stream<Arguments> rejected() {
        Map<String, Object> ok = row("Label", "Wert");
        return Stream.of(
                Arguments.of("validation-failed", Map.of("rows", Collections.nCopies(11, ok))),
                Arguments.of("validation-failed", Map.of()),
                Arguments.of("validation-failed", Map.of("rows", Arrays.asList(ok, null))),
                Arguments.of("invalid-text", Map.of("rows", List.of(row("Label", "x".repeat(241))))),
                Arguments.of("invalid-text", Map.of("rows", List.of(row(" ", "Wert")))),
                Arguments.of("invalid-text", Map.of("rows", List.of(row("Label", "a\0b")))),
                Arguments.of("invalid-text", Map.of("rows", List.of(Map.of(
                        "label", Collections.singletonMap("de", null), "value", Map.of("de", "Wert"))))),
                Arguments.of("invalid-language-key", Map.of("rows", List.of(Map.of(
                        "label", Map.of("de", "Label", "fr", "Libellé"), "value", Map.of("de", "Wert"))))),
                Arguments.of("missing-main-language", Map.of("rows", List.of(Map.of(
                        "label", Map.of("en", "Label"), "value", Map.of("de", "Wert"))))),
                Arguments.of("unknown-placeholder", Map.of("rows", List.of(row("Label", "{stay.checkout}")))));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("rejected")
    void invalidContentIsRejectedAndNothingChanges(String code, Map<String, Object> body) {
        admin().body(Map.of("rows", List.of(row("Vorher", "bleibt"))))
                .when().put(PATH).then().statusCode(200);

        admin().body(body).when().put(PATH)
                .then().statusCode(400).body("code", equalTo(code));

        admin().when().get(PATH).then().statusCode(200).body("rows.label.de", equalTo(List.of("Vorher")));
    }

    @Test
    void unreadableContentIsReportedAndCanBeReplaced() {
        QuarkusTransaction.requiringNew().run(() -> entityManager
                .createNativeQuery("insert into module_content (menu_item_key, schema_version, content)"
                        + " values ('info', 1, cast(:content as jsonb))")
                .setParameter("content", "{\"rows\": \"kaputt\"}")
                .executeUpdate());

        admin().when().get(PATH).then().statusCode(409).body("code", equalTo("module-content-unreadable"));

        admin().body(Map.of("rows", List.of())).when().put(PATH).then().statusCode(200);
        admin().when().get(PATH).then().statusCode(200).body("rows", hasSize(0));
    }

    @Test
    void aChangeIsAuditedWithoutContent() {
        admin().body(Map.of("rows", List.of(row("Code", SECRET)))).when().put(PATH).then().statusCode(200);

        List<?> rows = entityManager
                .createNativeQuery("select actor, action, entity, entity_id, field from audit_entry where id > :mark")
                .setParameter("mark", auditMark).getResultList();
        assertEquals(1, rows.size());
        assertEquals(Arrays.asList("admin", "replace", "module-content", "info", null),
                Arrays.asList((Object[]) rows.get(0)));
    }

    @Test
    void aChangeReachesAKioskThatPollsWithItsOldEtag() {
        String deviceToken = seedDevice();
        try {
            String before = content(deviceToken, null).getHeader("ETag");
            admin().body(Map.of("rows", List.of(row("Neu", "Inhalt")))).when().put(PATH).then().statusCode(200);

            Response after = content(deviceToken, before);
            assertEquals(200, after.statusCode());
            assertNotEquals(before, after.getHeader("ETag"));
        } finally {
            DeviceFixtures.deleteDevice(entityManager, deviceToken);
        }
    }

    @Test
    void aDeviceTokenCanNeitherReadNorReplaceTheContent() {
        String deviceToken = seedDevice();
        try {
            given().header("Authorization", "Bearer " + deviceToken)
                    .when().get(PATH).then().statusCode(403);
            given().header("Authorization", "Bearer " + deviceToken).contentType("application/json")
                    .body(Map.of("rows", List.of()))
                    .when().put(PATH).then().statusCode(403);
        } finally {
            DeviceFixtures.deleteDevice(entityManager, deviceToken);
        }
    }

    private String seedDevice() {
        long roomId = ((Number) entityManager.createNativeQuery("select id from room where code = '1'")
                .getSingleResult()).longValue();
        return DeviceFixtures.seedDevice(entityManager, roomId, "Info-Kiosk");
    }

    private static Response content(String deviceToken, String ifNoneMatch) {
        RequestSpecification request = given().header("Authorization", "Bearer " + deviceToken);
        if (ifNoneMatch != null) {
            request.header("If-None-Match", ifNoneMatch);
        }
        return request.when().get("/api/guest/content");
    }
}
