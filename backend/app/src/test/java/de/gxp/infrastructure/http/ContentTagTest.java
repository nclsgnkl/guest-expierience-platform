package de.gxp.infrastructure.http;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasItem;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.stream.IntStream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.MenuFixtures;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.response.Response;
import io.restassured.specification.RequestSpecification;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** Saving with {@code If-Match}, on everything that supports it, and the field an error is about. */
@QuarkusTest
class ContentTagTest {

    private static final String PROPERTY = "/api/manager/property";

    @Inject
    EntityManager entityManager;

    private String token;
    private String room;
    private String stay;
    private Map<String, Object> property;

    @BeforeEach
    void create() {
        token = ManagerFixtures.login();
        property = read(PROPERTY);
        room = "/api/manager/rooms/" + created("/api/manager/rooms",
                Map.of("code", "tag-test", "displayName", "Dachstudio"));
        // more digits than the database keeps
        stay = "/api/manager/stays/" + created("/api/manager/stays",
                Map.of("roomId", idOf(room), "displayName", "Anna Hofmann", "status", "BOOKED",
                        "checkIn", "2031-01-01T14:00:00.123456789Z", "checkOut", "2031-01-04T10:00:00Z"));
    }

    @AfterEach
    void remove() {
        manager().when().delete(stay).then().statusCode(204);
        manager().when().delete(room).then().statusCode(204);
        save(PROPERTY, property, null).then().statusCode(200);
    }

    @Test
    void aStaleVersionIsRefusedAndOverwritesNothing() {
        for (Target target : targets()) {
            String mine = tagOf(target.path);
            String theirs = save(target.path, target.with("Somebody else"), mine)
                    .then().statusCode(200).extract().header("ETag");
            assertNotEquals(mine, theirs, target.path);

            save(target.path, target.with("Too late"), mine)
                    .then().statusCode(412).body("code", equalTo("changed-meanwhile"));

            assertEquals("Somebody else", read(target.path).get(target.field), target.path);
            assertEquals(theirs, tagOf(target.path), "saving answers with the version that is read afterwards");
            save(target.path, target.with("Read again"), theirs).then().statusCode(200);
        }
    }

    @Test
    void withoutTheHeaderSavingWorksAsBefore() {
        for (Target target : targets()) {
            save(target.path, target.with("First"), null).then().statusCode(200);
            save(target.path, target.with("Second"), null).then().statusCode(200);
            assertEquals("Second", read(target.path).get(target.field), target.path);
        }
    }

    @Test
    void ofSeveralSavingAtOnceOnlyOneSucceeds() throws Exception {
        for (Target target : targets()) {
            String tag = tagOf(target.path);
            List<Callable<Integer>> attempts = IntStream.range(0, 8)
                    .<Callable<Integer>>mapToObj(i -> () -> save(target.path, target.with("Name " + i), tag).statusCode())
                    .toList();
            try (ExecutorService threads = Executors.newFixedThreadPool(attempts.size())) {
                int saved = 0;
                for (Future<Integer> answer : threads.invokeAll(attempts)) {
                    saved += answer.get() == 200 ? 1 : 0;
                }
                assertEquals(1, saved, target.path);
            }
        }
    }

    /** Of what is chosen for the menu and the home screen, for the property and for a room. */
    @Test
    void listsAreSavedAsAWholeAndHaveAVersionToo() throws Exception {
        List<Map<String, Object>> off = List.of(Map.of("menuItemKey", "services", "enabled", false));
        List<Map<String, Object>> cards = List.of(Map.of("module", "info", "card", "check-out"));
        List<Map<String, Object>> widgets = List.of(Map.of("module", "transit", "widget", "departures"));
        MenuFixtures.enableTransit(entityManager);
        try {
            for (String scope : List.of("/api/manager", room)) {
                Map<String, List<Map<String, Object>>> contents = Map.of("/menu-config", off, "/action-cards", cards,
                        "/widgets", widgets);
                for (var entry : contents.entrySet()) {
                    String path = scope + entry.getKey();
                    if (entry.getValue() == off) {
                        saveList(path, List.of(), null).then().statusCode(200);
                    }
                    String empty = tagOf(path);
                    List<Callable<Integer>> attempts = IntStream.range(0, 6)
                            .<Callable<Integer>>mapToObj(i -> () -> saveList(path, entry.getValue(), empty).statusCode())
                            .toList();
                    List<Integer> answers = new ArrayList<>();
                    try (ExecutorService threads = Executors.newFixedThreadPool(attempts.size())) {
                        for (Future<Integer> answer : threads.invokeAll(attempts)) {
                            answers.add(answer.get());
                        }
                    }
                    answers.sort(null);
                    assertEquals(List.of(200, 412, 412, 412, 412, 412), answers, path);
                    String filled = tagOf(path);
                    assertNotEquals(empty, filled, path);
                    assertEquals(empty, saveList(path, List.of(), filled).then().statusCode(200)
                            .extract().header("ETag"), path);
                }
            }
        } finally {
            MenuFixtures.resetPropertyConfig(entityManager);
        }
    }

    private Response saveList(String path, List<?> content, String tag) {
        RequestSpecification request = manager().body(content);
        return (tag == null ? request : request.header("If-Match", tag)).when().put(path);
    }

    @Test
    void anErrorNamesTheField() {
        Map<String, Object> wrong = new HashMap<>(property);
        wrong.put("timezone", "Europe/Nowhere");
        errorField(PROPERTY, wrong, "timezone");

        wrong = new HashMap<>(property);
        wrong.put("headline", Map.of("de", "Hallo {stay.name}", "en", "Hello"));
        errorField(PROPERTY, wrong, "headline.de");

        wrong = new HashMap<>(property);
        wrong.put("paragraph", Map.of("de", " "));
        wrong.put("mainLanguage", "de");
        errorField(PROPERTY, wrong, "paragraph.de");

        wrong = read(room);
        wrong.put("displayName", "");
        errorField(room, wrong, "displayName");

        wrong = read(room);
        wrong.remove("code");
        errorField(room, wrong, "code");

        wrong = read(room);
        wrong.put("artworkAssetId", 999999);
        errorField(room, wrong, "artworkAssetId");

        wrong = read(stay);
        wrong.put("checkOut", wrong.get("checkIn"));
        errorField(stay, wrong, "checkOut");
    }

    private record Target(String path, String field, Map<String, Object> content) {
        Map<String, Object> with(String value) {
            Map<String, Object> changed = new HashMap<>(content);
            changed.put(field, value);
            return changed;
        }
    }

    private List<Target> targets() {
        return List.of(new Target(PROPERTY, "name", property), new Target(room, "displayName", read(room)),
                new Target(stay, "displayName", read(stay)));
    }

    private void errorField(String path, Map<String, Object> content, String field) {
        save(path, content, null).then().statusCode(400).body("details.field", hasItem(field));
    }

    private RequestSpecification manager() {
        return given().header("Authorization", "Bearer " + token).contentType("application/json");
    }

    private Response save(String path, Map<String, Object> content, String tag) {
        RequestSpecification request = manager().body(content);
        return (tag == null ? request : request.header("If-Match", tag)).when().put(path);
    }

    private Map<String, Object> read(String path) {
        return new HashMap<>(manager().when().get(path).then().statusCode(200).extract().jsonPath().getMap("$"));
    }

    private String tagOf(String path) {
        return manager().when().get(path).then().statusCode(200).extract().header("ETag");
    }

    private int created(String path, Map<String, Object> content) {
        return manager().body(content).when().post(path).then().statusCode(201).extract().path("id");
    }

    private static int idOf(String path) {
        return Integer.parseInt(path.substring(path.lastIndexOf('/') + 1));
    }
}
