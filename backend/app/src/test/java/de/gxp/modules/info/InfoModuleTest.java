package de.gxp.modules.info;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasSize;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;

import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;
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
        return Map.of("label", Map.of("de", label), "value", Map.of("de", value), "style", "TEXT");
    }

    private static Map<String, Object> topic(String id, String title, List<?> rows, List<?> links) {
        return Map.of("id", id, "title", Map.of("de", title), "rows", rows, "links", links);
    }

    private static Map<String, Object> topics(Object... topics) {
        return Map.of("topics", Arrays.asList(topics));
    }

    /** One valid topic with one property replaced. */
    private static Map<String, Object> topicWith(String property, Object value) {
        Map<String, Object> topic = new HashMap<>(topic("a", "Titel", List.of(row("Label", "Wert")), List.of()));
        topic.put(property, value);
        return topics(topic);
    }

    @Test
    void theStoredContentIsReadBackRawAndReplacedAsAWhole() {
        admin().when().get(PATH).then().statusCode(200).body("topics", hasSize(0));

        admin().body(topics(
                        topic("a", "Gast", List.of(row("Gast", "{stay.displayName}"), row("Code", SECRET)),
                                List.of("wlan", "surroundings", "weather")),
                        topic("b", "Zwei", List.of(row("Label", "Wert")), List.of())))
                .when().put(PATH).then().statusCode(200);
        admin().when().get(PATH).then().statusCode(200)
                .body("topics.id", equalTo(List.of("a", "b")))
                .body("topics[0].rows[0].value.de", equalTo("{stay.displayName}"))
                .body("topics[0].rows[0].style", equalTo("TEXT"))
                .body("topics[0].links", equalTo(List.of("wlan", "surroundings", "weather")));

        admin().body(topicWith("title", Map.of("de", "x".repeat(40))))
                .when().put(PATH).then().statusCode(200);
        admin().when().get(PATH).then().statusCode(200)
                .body("topics", hasSize(1))
                .body("topics[0].title.de", equalTo("x".repeat(40)));
    }

    @Test
    void contentAtEveryLimitIsAccepted() {
        List<?> rows = Collections.nCopies(10, row("x".repeat(240), "x".repeat(240)));
        Object[] all = IntStream.range(0, 20)
                .mapToObj(i -> topic("t" + i, "Titel", rows, List.of("wlan", "transit", "weather")))
                .toArray();

        admin().body(topics(all)).when().put(PATH).then().statusCode(200);
    }

    @Test
    void aTopicWithOnlyALedeIsEnough() {
        admin().body(topics(Map.of("id", "a", "title", Map.of("de", "Titel"),
                        "lede", Map.of("de", "x".repeat(240)), "rows", List.of(), "links", List.of())))
                .when().put(PATH).then().statusCode(200);
    }

    static Stream<Arguments> rejected() {
        Map<String, Object> ok = row("Label", "Wert");
        Object[] tooMany = IntStream.range(0, 21)
                .mapToObj(i -> topic("t" + i, "Titel", List.of(ok), List.of()))
                .toArray();
        Map<String, Object> valid = topic("a", "Titel", List.of(ok), List.of());
        return Stream.of(
                Arguments.of("validation-failed", topics(tooMany)),
                Arguments.of("validation-failed", Map.of()),
                Arguments.of("validation-failed", topics(valid, null)),
                Arguments.of("validation-failed", topics(valid, valid)),
                Arguments.of("validation-failed", topicWith("id", "Schlüssel 1")),
                Arguments.of("validation-failed", topicWith("rows", Collections.nCopies(11, ok))),
                Arguments.of("validation-failed", topicWith("rows", Arrays.asList(ok, null))),
                Arguments.of("validation-failed", topicWith("rows", List.of())),
                Arguments.of("validation-failed", topicWith("rows", List.of(
                        Map.of("label", Map.of("de", "Label"), "value", Map.of("de", "Wert"))))),
                Arguments.of("validation-failed",
                        topicWith("links", List.of("wlan", "transit", "weather", "surroundings"))),
                Arguments.of("validation-failed", topicWith("links", List.of("wlan", "wlan"))),
                Arguments.of("validation-failed", topicWith("links", Arrays.asList("wlan", null))),
                // no value of the contract's enum: already refused while reading the body
                Arguments.of("malformed-request-body", topicWith("links", List.of("home"))),
                Arguments.of("invalid-text", topicWith("title", Map.of("de", "x".repeat(41)))),
                Arguments.of("invalid-text", topicWith("lede", Map.of("de", "x".repeat(241)))),
                Arguments.of("invalid-text", topicWith("rows", List.of(row("Label", "x".repeat(241))))),
                Arguments.of("invalid-text", topicWith("rows", List.of(row(" ", "Wert")))),
                Arguments.of("invalid-text", topicWith("rows", List.of(row("Label", "a\0b")))),
                Arguments.of("invalid-text", topicWith("rows", List.of(Map.of("style", "TEXT",
                        "label", Collections.singletonMap("de", null), "value", Map.of("de", "Wert"))))),
                Arguments.of("invalid-language-key", topicWith("title", Map.of("de", "Titel", "fr", "Titre"))),
                Arguments.of("missing-main-language", topicWith("title", Map.of("en", "Title"))),
                Arguments.of("missing-main-language", topicWith("lede", Map.of("en", "Lede"))),
                Arguments.of("missing-main-language", topicWith("rows", List.of(Map.of("style", "TEXT",
                        "label", Map.of("en", "Label"), "value", Map.of("de", "Wert"))))),
                Arguments.of("unknown-placeholder", topicWith("rows", List.of(row("Label", "{stay.checkout}")))));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("rejected")
    void invalidContentIsRejectedAndNothingChanges(String code, Map<String, Object> body) {
        admin().body(topicWith("title", Map.of("de", "Vorher")))
                .when().put(PATH).then().statusCode(200);

        admin().body(body).when().put(PATH)
                .then().statusCode(400).body("code", equalTo(code));

        admin().when().get(PATH).then().statusCode(200).body("topics.title.de", equalTo(List.of("Vorher")));
    }

    @Test
    void unreadableContentIsReportedAndCanBeReplaced() {
        QuarkusTransaction.requiringNew().run(() -> entityManager
                .createNativeQuery("insert into module_content (menu_item_key, schema_version, content)"
                        + " values ('info', 2, cast(:content as jsonb))")
                .setParameter("content", "{\"topics\": \"kaputt\"}")
                .executeUpdate());

        admin().when().get(PATH).then().statusCode(409).body("code", equalTo("module-content-unreadable"));

        admin().body(topics()).when().put(PATH).then().statusCode(200);
        admin().when().get(PATH).then().statusCode(200).body("topics", hasSize(0));
    }

    @Test
    void aChangeIsAuditedWithoutContent() {
        admin().body(topicWith("rows", List.of(row("Code", SECRET)))).when().put(PATH).then().statusCode(200);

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
            admin().body(topicWith("title", Map.of("de", "Neu"))).when().put(PATH).then().statusCode(200);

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
                    .body(topics())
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
