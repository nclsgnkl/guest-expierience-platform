package de.gxp.user.control;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasItems;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.Instant;

import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.PreviewFixtures;
import de.gxp.user.entity.ManagerUser;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.response.ValidatableResponse;
import jakarta.inject.Inject;

/** The command writes past the running app, through a database connection of its own as in production. */
@QuarkusTest
class ResetPasswordTest {

    private static final String LISA = "lisa";
    private static final String FORGOTTEN = "forgotten-password";
    private static final String NEW = "a-new-password";

    @Inject
    ManagerUserRepository users;
    @Inject
    Pbkdf2PasswordHasher hasher;
    @ConfigProperty(name = "quarkus.datasource.jdbc.url")
    String url;
    @ConfigProperty(name = "quarkus.datasource.username")
    String databaseUser;
    @ConfigProperty(name = "quarkus.datasource.password")
    String databasePassword;

    @BeforeEach
    void addAccount() {
        QuarkusTransaction.requiringNew().run(() -> {
            ManagerUser user = new ManagerUser();
            user.username = LISA;
            user.passwordHash = hasher.hash(FORGOTTEN);
            user.createdAt = Instant.now();
            user.updatedAt = user.createdAt;
            users.persist(user);
        });
    }

    @AfterEach
    void removeAccount() {
        QuarkusTransaction.requiringNew().run(() -> users.delete("username", LISA));
    }

    @Test
    void theNewPasswordWorksAndEverySessionOfTheAccountEndsInTheRunningApp() throws SQLException {
        String lisa = ManagerFixtures.login(LISA, FORGOTTEN);
        String admin = ManagerFixtures.login();
        property(lisa).statusCode(200);
        String preview = PreviewFixtures.start(lisa, PreviewFixtures.firstRoom(lisa), false);
        PreviewFixtures.content(preview).statusCode(200);

        assertTrue(reset(LISA));

        PreviewFixtures.content(preview).statusCode(401);
        property(lisa).statusCode(401);
        property(admin).statusCode(200);
        ManagerFixtures.attempt(LISA, FORGOTTEN).then().statusCode(401);
        property(ManagerFixtures.login(LISA, NEW)).statusCode(200);
    }

    @Test
    void theAuditLogNamesTheAccountAndThatItHappenedOnTheBox() throws SQLException {
        assertTrue(reset(LISA));

        given().header("Authorization", "Bearer " + ManagerFixtures.login())
                .when().get("/api/manager/audit?size=2")
                .then().statusCode(200)
                .body("entries.action", hasItems("password-reset"))
                .rootPath("entries.find { it.action == 'password-reset' }")
                .body("entityId", equalTo(LISA))
                .body("address", equalTo("console"))
                .body("actor", nullValue());
    }

    @Test
    void aDeactivatedAccountStaysAsItIs() throws SQLException {
        QuarkusTransaction.requiringNew().run(() -> users.update("active = false where username = ?1", LISA));

        assertFalse(reset(LISA));

        QuarkusTransaction.requiringNew().run(
                () -> assertTrue(hasher.verify(FORGOTTEN, users.byUsername(LISA).passwordHash)));
    }

    @Test
    void refusesAPasswordThatCouldNotBeUsedToLogIn() {
        assertNotNull(ResetPassword.problemOf("short".toCharArray()));
        assertNotNull(ResetPassword.problemOf("lost-\uFFFD\uFFFDcharacter".toCharArray()));
        assertNull(ResetPassword.problemOf(NEW.toCharArray()));
    }

    @Test
    void takesNoPasswordAsAnArgument() {
        assertEquals(1, ResetPassword.run(new String[] { NEW }, null));
    }

    private boolean reset(String username) throws SQLException {
        try (Connection database = DriverManager.getConnection(url, databaseUser, databasePassword)) {
            return ResetPassword.reset(database, username, NEW);
        }
    }

    private static ValidatableResponse property(String token) {
        return given().header("Authorization", "Bearer " + token).when().get("/api/manager/property").then();
    }
}
