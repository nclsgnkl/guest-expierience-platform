package de.gxp.onboarding;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.anEmptyMap;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.notNullValue;

import java.util.Map;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.PreviewFixtures;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.response.ValidatableResponse;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

@QuarkusTest
class OnboardingResourceTest {

    private static final String PATH = "/api/manager/onboarding";
    private static final Map<String, Object> FRESH = Map.of("state", "new", "steps", Map.of());

    @Inject
    EntityManager entityManager;

    private String manager;

    @BeforeEach
    void login() {
        manager = ManagerFixtures.login();
    }

    @AfterEach
    void restore() {
        put(manager, FRESH).statusCode(200);
    }

    @Test
    void whatOneManagerSavesTheNextSessionReads() {
        Map<String, String> steps = Map.of("property", "done", "wlan", "skipped");

        put(manager, Map.of("state", "started", "steps", steps)).statusCode(200)
                .body("state", equalTo("started")).body("steps", equalTo(steps));

        get(ManagerFixtures.login()).statusCode(200)
                .body("state", equalTo("started")).body("steps", equalTo(steps));
    }

    @Test
    void savingReplacesTheStepsOfBefore() {
        put(manager, Map.of("state", "started", "steps", Map.of("property", "done"))).statusCode(200);
        put(manager, Map.of("state", "finished", "steps", Map.of())).statusCode(200);

        get(manager).statusCode(200).body("state", equalTo("finished")).body("steps", anEmptyMap());
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "{\"state\": \"started\", \"steps\": {\"\": \"done\"}}",
            "{\"state\": \"started\", \"steps\": {\"WLAN\": \"done\"}}",
            "{\"state\": \"started\", \"steps\": {\"-wlan\": \"done\"}}",
            "{\"state\": \"started\", \"steps\": {\"wlan\\u0000\": \"done\"}}",
            "{\"state\": \"started\", \"steps\": {\"wlan\\n\": \"done\"}}",
            "{\"state\": \"started\", \"steps\": {\"wlan\": \"open\"}}",
            "{\"state\": \"started\", \"steps\": {\"wlan\": null}}",
            "{\"state\": \"started\", \"steps\": null}",
            "{\"state\": \"started\"}",
            "{\"state\": \"paused\", \"steps\": {}}",
            "{\"state\": null, \"steps\": {}}",
            "{\"steps\": {}}" })
    void whatIsNoProgressIsRefusedAndChangesNothing(String body) {
        put(manager, body).statusCode(400).body("code", notNullValue());

        get(manager).body("state", equalTo("new")).body("steps", anEmptyMap());
    }

    @Test
    void aKeyMayHave64CharactersAndNoMore() {
        put(manager, Map.of("state", "started", "steps", Map.of("a".repeat(64), "done"))).statusCode(200);
        put(manager, Map.of("state", "started", "steps", Map.of("a".repeat(65), "done"))).statusCode(400)
                .body("code", equalTo("invalid-step-key"));
    }

    @Test
    void thereMayBe64StepsAndNoMore() {
        put(manager, Map.of("state", "started", "steps", steps(64))).statusCode(200);
        put(manager, Map.of("state", "started", "steps", steps(65))).statusCode(400)
                .body("code", equalTo("validation-failed"));
    }

    @Test
    void onlyAManagerGetsToIt() {
        given().when().get(PATH).then().statusCode(401);
        given().contentType("application/json").body(FRESH).when().put(PATH).then().statusCode(401);

        long room = PreviewFixtures.firstRoom(manager);
        String preview = PreviewFixtures.start(manager, room, true);
        get(preview).statusCode(403);
        put(preview, FRESH).statusCode(403);

        String device = DeviceFixtures.seedDevice(entityManager, room, "Onboarding");
        try {
            get(device).statusCode(403);
            put(device, FRESH).statusCode(403);
        } finally {
            DeviceFixtures.deleteDevice(entityManager, device);
        }
    }

    private static Map<String, String> steps(int count) {
        return IntStream.range(0, count).boxed().collect(Collectors.toMap(i -> "step-" + i, i -> "done"));
    }

    private static ValidatableResponse get(String token) {
        return PreviewFixtures.get(token, PATH);
    }

    private static ValidatableResponse put(String token, Object body) {
        return given().header("Authorization", "Bearer " + token).contentType("application/json").body(body)
                .when().put(PATH).then();
    }
}
