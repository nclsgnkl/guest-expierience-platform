package de.gxp.modulehost;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import de.gxp.infrastructure.testsupport.ManagerFixtures;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.response.Response;
import io.restassured.specification.RequestSpecification;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** Saving the content of a module with {@code If-Match}. */
@QuarkusTest
class ModuleContentTagTest {

    private static final String PATH = "/api/manager/modules/";

    @Inject
    EntityManager entityManager;

    private String token;

    @BeforeEach
    void login() {
        token = ManagerFixtures.login();
    }

    @AfterEach
    void remove() {
        sql("delete from module_content");
    }

    /** None of it makes the box load anything. */
    static Stream<Arguments> contents() {
        return Stream.of(
                Arguments.of("info", topic("Parken", "Im Hof"), topic("Müll", "Hinter dem Haus")),
                Arguments.of("wlan", wifi(" Gäste ", "geheim 123 "), wifi("Gäste", "geheim 123")),
                Arguments.of("weather", weather("Pentling"), weather("Regensburg")),
                Arguments.of("transit", Map.of("region", "Regensburg"), Map.of("region", "Pentling")),
                Arguments.of("surroundings", Map.of("automaticUpdates", false), Map.of("automaticUpdates", true)));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("contents")
    void ofSeveralSavingAtOnceOnlyOneSucceedsAndAStaleVersionIsRefused(String module, Map<String, ?> before,
            Map<String, ?> after) throws Exception {
        String saved = save(module, before, null).then().statusCode(200).extract().header("ETag");
        String mine = read(module).header("ETag");
        assertNotNull(mine);
        assertEquals(mine, saved, "saving answers with the version that is read afterwards");

        List<Callable<Integer>> attempts = IntStream.range(0, 6)
                .<Callable<Integer>>mapToObj(i -> () -> save(module, after, mine).statusCode()).toList();
        try (ExecutorService threads = Executors.newFixedThreadPool(attempts.size())) {
            int succeeded = 0;
            for (Future<Integer> answer : threads.invokeAll(attempts)) {
                succeeded += answer.get() == 200 ? 1 : 0;
            }
            assertEquals(1, succeeded);
        }

        Response theirs = read(module);
        assertNotEquals(mine, theirs.header("ETag"));
        save(module, before, mine).then().statusCode(412).body("code", equalTo("changed-meanwhile"));
        assertEquals(theirs.asString(), read(module).asString());
        save(module, before, theirs.header("ETag")).then().statusCode(200);
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("contents")
    void whatWasReadBeforeAnythingWasStoredCanBeSavedOnce(String module, Map<String, ?> first, Map<String, ?> second) {
        if (module.equals("wlan")) {
            return; // answers 404 then, so there is no version
        }
        String nothing = read(module).header("ETag");

        save(module, first, nothing).then().statusCode(200);
        save(module, second, nothing).then().statusCode(412);
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("contents")
    void contentThatCannotBeReadIsReplacedOnlyWithoutAVersion(String module, Map<String, ?> before,
            Map<String, ?> after) {
        String tag = save(module, before, null).then().statusCode(200).extract().header("ETag");
        sql("update module_content set schema_version = 99");
        request().when().get(PATH + module).then().statusCode(409).body("code", equalTo("module-content-unreadable"));

        save(module, after, tag).then().statusCode(412);
        save(module, after, null).then().statusCode(200);
        read(module);
    }

    private static Map<String, Object> topic(String title, String lede) {
        return Map.of("topics", List.of(Map.of("id", "a", "title", Map.of("de", title),
                "lede", Map.of("de", lede), "rows", List.of(), "links", List.of())));
    }

    private static Map<String, Object> wifi(String name, String password) {
        return Map.of("ssid", name, "password", password, "security", "WPA", "hidden", false);
    }

    /** No such station: nothing answers at the source of the tests. */
    private static Map<String, Object> weather(String place) {
        return Map.of("place", place, "station",
                Map.of("id", "00000", "name", "KEINE", "lat", 49.0333, "lon", 12.1, "elevation", 365));
    }

    private RequestSpecification request() {
        return given().header("Authorization", "Bearer " + token).contentType("application/json");
    }

    private Response save(String module, Map<String, ?> content, String tag) {
        RequestSpecification request = request().body(content);
        return (tag == null ? request : request.header("If-Match", tag)).when().put(PATH + module);
    }

    private Response read(String module) {
        return request().when().get(PATH + module).then().statusCode(200).extract().response();
    }

    private void sql(String statement) {
        QuarkusTransaction.requiringNew().run(() -> entityManager.createNativeQuery(statement).executeUpdate());
    }
}
