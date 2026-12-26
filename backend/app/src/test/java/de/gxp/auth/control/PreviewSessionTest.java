package de.gxp.auth.control;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;

import java.time.Instant;
import java.util.Map;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.PreviewFixtures;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/**
 * A preview ends with the manager's session, however that ends, and never prolongs it. The
 * command on the box is in {@code ResetPasswordTest}, the clock in {@link TokenStoreTest}.
 */
@QuarkusTest
class PreviewSessionTest {

    private static final String LISA = "preview-lisa";
    private static final String PASSWORD = "preview-password-1";

    @Inject
    EntityManager entityManager;
    @Inject
    TokenStore tokenStore;

    private String admin;
    private long lisaId;
    private String lisa;
    private String preview;

    @BeforeEach
    void lisaLooksAtARoom() {
        admin = ManagerFixtures.login();
        lisaId = given().header("Authorization", "Bearer " + admin).contentType("application/json")
                .body(Map.of("username", LISA, "password", PASSWORD))
                .when().post("/api/manager/users").then().statusCode(201).extract().jsonPath().getLong("id");
        lisa = ManagerFixtures.login(LISA, PASSWORD);
        preview = PreviewFixtures.start(lisa, PreviewFixtures.firstRoom(lisa), false);
        PreviewFixtures.content(preview).statusCode(200);
    }

    @AfterEach
    void removeLisa() {
        QuarkusTransaction.requiringNew().run(() -> entityManager
                .createNativeQuery("delete from manager_user where username = :name").setParameter("name", LISA)
                .executeUpdate());
    }

    @Test
    void readingLeavesTheEndOfTheSessionWhereItWas() throws InterruptedException {
        Instant end = tokenStore.peek(TokenStore.sha256Hex(lisa)).expiry();
        Thread.sleep(20);

        PreviewFixtures.content(preview).statusCode(200).header(TokenExpiryResponseFilter.HEADER, nullValue());

        assertEquals(end, tokenStore.peek(TokenStore.sha256Hex(lisa)).expiry());
    }

    @Test
    void itEndsWithTheLogout() {
        String other = ManagerFixtures.login(LISA, PASSWORD);

        change(other, "POST", "/api/manager/logout", null);
        PreviewFixtures.content(preview).statusCode(200);

        change(lisa, "POST", "/api/manager/logout", null);
        PreviewFixtures.content(preview).statusCode(401);
    }

    @Test
    void itEndsWithAPasswordChange() {
        change(lisa, "PUT", "/api/manager/password",
                Map.of("currentPassword", PASSWORD, "newPassword", "another-password-1"));

        PreviewFixtures.content(preview).statusCode(401);
    }

    @Test
    void itEndsWhenSomebodyElseResetsThePassword() {
        change(admin, "PUT", "/api/manager/users/" + lisaId + "/password", Map.of("newPassword", "reset-password-1"));

        PreviewFixtures.content(preview).statusCode(401);
    }

    @Test
    void itEndsWithADeactivatedAccount() {
        change(admin, "POST", "/api/manager/users/" + lisaId + "/deactivate", null);

        PreviewFixtures.content(preview).statusCode(401);
    }

    private static void change(String token, String method, String path, Object body) {
        var request = given().header("Authorization", "Bearer " + token);
        if (body != null) {
            request = request.contentType("application/json").body(body);
        }
        request.when().request(method, path).then().statusCode(204);
    }
}
