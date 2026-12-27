package de.gxp.factoryreset.control;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.TrustedProxyProfile;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** A manager who has logged in from outside the house, with a second factor. */
@QuarkusTest
@TestProfile(TrustedProxyProfile.class)
class FactoryResetThroughProxyTest {

    private static final String PATH = "/api/manager/factory-reset";
    private static final String HOST = "factory-reset-remote";
    private static final String RECOVERY_CODE = "aaaaa11111";

    @Inject
    RestartMock restart;

    @Inject
    EntityManager entityManager;

    @BeforeEach
    void anAccountWithASecondFactor() {
        execute("INSERT INTO manager_user (username, password_hash, active, created_at, updated_at, totp_secret,"
                + " totp_confirmed_at) SELECT '" + HOST + "', password_hash, true, now(), now(), 'c2VjcmV0', now()"
                + " FROM manager_user WHERE username = '" + ManagerFixtures.USERNAME + "'");
        execute("INSERT INTO manager_recovery_code (user_id, code_hash) SELECT id, '"
                + DeviceFixtures.sha256Hex(RECOVERY_CODE) + "' FROM manager_user WHERE username = '" + HOST + "'");
    }

    @AfterEach
    void removeTheAccount() {
        restart.forget();
        execute("DELETE FROM factory_reset");
        execute("DELETE FROM manager_recovery_code WHERE user_id IN (SELECT id FROM manager_user WHERE username = '"
                + HOST + "')");
        execute("DELETE FROM manager_user WHERE username = '" + HOST + "'");
        execute("DELETE FROM audit_entry WHERE entity_id = '" + HOST + "'");
    }

    @Test
    void nobodyResetsTheBoxFromOutside() {
        String token = given().header("Forwarded", "for=203.0.113.71").contentType("application/json")
                .body(Map.of("username", HOST, "password", ManagerFixtures.PASSWORD, "recoveryCode", RECOVERY_CODE))
                .when().post("/api/manager/login").then().statusCode(200).extract().path("token");

        // the wrong ones are neither looked at nor counted
        for (String password : List.of("wrong-1", "wrong-2", "wrong-3", "wrong-4", "wrong-5", "wrong-6",
                ManagerFixtures.PASSWORD)) {
            given().header("Forwarded", "for=203.0.113.71").header("Authorization", "Bearer " + token)
                    .contentType("application/json").body(Map.of("password", password))
                    .when().post(PATH).then().statusCode(403).body("code", equalTo("factory-reset-on-site-only"));
        }

        assertEquals(List.of(), entityManager.createNativeQuery("SELECT state FROM factory_reset").getResultList());
        assertEquals(List.of(), restart.exits());
    }

    private void execute(String sql) {
        QuarkusTransaction.requiringNew().run(() -> entityManager.createNativeQuery(sql).executeUpdate());
    }
}
