package de.gxp.factoryreset.control;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.logging.LogRecord;
import java.util.stream.Stream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.LogSweep;
import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.infrastructure.testsupport.PreviewFixtures;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.response.ValidatableResponse;
import io.restassured.specification.RequestSpecification;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** Asking for a reset and what the manager app learns about it; {@link RestartMock} ends nothing. */
@QuarkusTest
class FactoryResetRequestTest {

    private static final String PATH = "/api/manager/factory-reset";
    private static final String COLLEAGUE = "factory-reset-colleague";

    @Inject
    RestartMock restart;

    @Inject
    FactoryResetControl control;

    @Inject
    EntityManager entityManager;

    private final LogSweep logs = new LogSweep();
    private String manager;

    @BeforeEach
    void login() {
        manager = ManagerFixtures.login();
        logs.start();
    }

    /** A request that stays behind would reset the database at the start of the next test profile. */
    @AfterEach
    void nothingStaysRequestedAndNothingSecretWasLogged() {
        logs.stop();
        restart.forget();
        execute("DROP TRIGGER IF EXISTS full_disk ON factory_reset");
        execute("DELETE FROM factory_reset");
        execute("DELETE FROM manager_user WHERE username = '" + COLLEAGUE + "'");
        for (LogRecord record : logs.records()) {
            String line = record.getMessage() + " " + Arrays.toString(record.getParameters()) + " " + record.getThrown();
            for (String secret : List.of(ManagerFixtures.PASSWORD, "wrong-", manager, "127.0.0.1")) {
                assertFalse(line.contains(secret), "nothing secret may be logged: " + line);
            }
        }
    }

    @Test
    void theRequestIsStoredAndAnsweredBeforeTheBoxRestarts() {
        state("none");

        reset(manager, ManagerFixtures.PASSWORD).statusCode(202).body("state", equalTo("requested"));

        assertEquals(List.of("requested " + ManagerFixtures.USERNAME + " 127.0.0.1 0"), stored());
        assertEquals(List.of(true), exits());
        state("requested");
    }

    @Test
    void aWrongPasswordIsRefusedAndCountsTowardsTheLoginThrottle() throws InterruptedException {
        for (int i = 0; i < 5; i++) {
            reset(manager, "wrong-" + i).statusCode(400).body("code", equalTo("current-password-mismatch"));
        }
        reset(manager, ManagerFixtures.PASSWORD).statusCode(429)
                .header("Retry-After", equalTo("1")).body("code", equalTo("too-many-attempts"));
        ManagerFixtures.attempt(ManagerFixtures.USERNAME, ManagerFixtures.PASSWORD).then().statusCode(429);

        assertEquals(List.of(), stored());
        assertEquals(List.of(), restart.exits());

        Thread.sleep(1100);
        reset(manager, ManagerFixtures.PASSWORD).statusCode(202);
        ManagerFixtures.login(); // clears the address for the other tests
    }

    @Test
    void onlyAManagerMayAskReadAndDismiss() {
        long room = PreviewFixtures.firstRoom(manager);
        String device = DeviceFixtures.seedDevice(entityManager, room, "Tablet");
        try {
            execute("INSERT INTO factory_reset (id, state, user_id, address, requested_at)"
                    + " VALUES (1, 'failed', 1, '192.168.1.7', now())");
            for (String token : List.of(device, PreviewFixtures.start(manager, room, true))) {
                reset(token, ManagerFixtures.PASSWORD).statusCode(403);
                as(token).when().get(PATH).then().statusCode(403);
                as(token).when().delete(PATH).then().statusCode(403);
            }
            given().contentType("application/json").body(Map.of("password", ManagerFixtures.PASSWORD))
                    .when().post(PATH).then().statusCode(401);
            given().when().get(PATH).then().statusCode(401);
            given().when().delete(PATH).then().statusCode(401);

            state("failed");
            assertEquals(List.of(), restart.exits());
        } finally {
            DeviceFixtures.deleteDevice(entityManager, device);
        }
    }

    @Test
    void askedForTwiceTheBoxRestartsOnce() {
        List<CompletableFuture<Integer>> answers = Stream.generate(() -> CompletableFuture.supplyAsync(
                () -> reset(manager, ManagerFixtures.PASSWORD).extract().statusCode())).limit(2).toList();

        assertEquals(List.of(202, 202), answers.stream().map(CompletableFuture::join).toList());
        assertEquals(List.of(true), exits());
        assertEquals(1, stored().size());
    }

    @Test
    void anotherAccountCannotTakeOverAResetThatIsUnderWay() {
        execute("INSERT INTO manager_user (username, password_hash, active, created_at, updated_at) SELECT '"
                + COLLEAGUE + "', password_hash, true, now(), now() FROM manager_user WHERE username = '"
                + ManagerFixtures.USERNAME + "'");
        String colleague = ManagerFixtures.login(COLLEAGUE, ManagerFixtures.PASSWORD);
        reset(manager, ManagerFixtures.PASSWORD).statusCode(202);

        reset(colleague, ManagerFixtures.PASSWORD).statusCode(409).body("code", equalTo("factory-reset-in-progress"));

        assertEquals(List.of("requested " + ManagerFixtures.USERNAME + " 127.0.0.1 0"), stored());
        assertEquals(List.of(true), exits());
    }

    @Test
    void whatIsUnderWayCannotBeDismissed() {
        reset(manager, ManagerFixtures.PASSWORD).statusCode(202);

        as(manager).when().delete(PATH).then().statusCode(409).body("code", equalTo("factory-reset-in-progress"));

        assertEquals(1, stored().size());
        state("requested");
    }

    @Test
    void aFailedResetIsReportedUntilItIsDismissed() {
        leftBehind("failed", 3);
        state("failed");

        dismiss();
        state("none");
        dismiss();
    }

    @Test
    void aFailedResetCanBeAskedForAgainWithAllAttempts() {
        leftBehind("failed", 3);

        reset(manager, ManagerFixtures.PASSWORD).statusCode(202);

        assertEquals(List.of("requested " + ManagerFixtures.USERNAME + " 127.0.0.1 0"), stored());
        assertEquals(List.of(true), exits());
    }

    @Test
    void aRequestThatTheLastStartLeftBehindHasFailedAndNoLaterStartCarriesItOut() {
        leftBehind("requested", 1);

        state("failed");

        assertEquals(List.of("failed " + ManagerFixtures.USERNAME + " 192.168.1.7 1"), stored());
        dismiss();
        state("none");
    }

    @Test
    void aLeftBehindRequestIsReportedAndDismissedAlsoWhileTheDatabaseStoresNothing() {
        leftBehind("requested", 0);
        fillDisk();

        state("failed");
        assertEquals(1, stored().size());

        dismiss();
        state("none");
    }

    @Test
    void whatWasReportedAsFailedIsNotedAsSoonAsTheDatabaseStoresAgain() {
        leftBehind("requested", 0);
        fillDisk();
        state("failed");
        assertThrows(RuntimeException.class, control::abandonLeftBehind);
        assertEquals(List.of("requested " + ManagerFixtures.USERNAME + " 192.168.1.7 0"), stored());

        execute("DROP TRIGGER full_disk ON factory_reset");
        control.abandonLeftBehind();

        assertEquals(List.of("failed " + ManagerFixtures.USERNAME + " 192.168.1.7 0"), stored());
    }

    /** Otherwise a power cut before the restart would lose it. */
    @Test
    void aRequestThatThisProcessHasTakenIsNotAbandoned() {
        reset(manager, ManagerFixtures.PASSWORD).statusCode(202);

        control.abandonLeftBehind();

        assertEquals(List.of("requested " + ManagerFixtures.USERNAME + " 127.0.0.1 0"), stored());
        state("requested");
    }

    private void fillDisk() {
        execute("""
                CREATE OR REPLACE FUNCTION pg_temp.full_disk() RETURNS trigger LANGUAGE plpgsql AS
                    $$ BEGIN RAISE EXCEPTION USING ERRCODE = 'disk_full'; END $$;
                CREATE TRIGGER full_disk BEFORE UPDATE ON factory_reset EXECUTE FUNCTION pg_temp.full_disk()""");
    }

    private void leftBehind(String state, int attempts) {
        execute("INSERT INTO factory_reset (id, state, user_id, address, requested_at, attempts) SELECT 1, '" + state
                + "', id, '192.168.1.7', now(), " + attempts + " FROM manager_user WHERE username = '"
                + ManagerFixtures.USERNAME + "'");
    }

    private void state(String expected) {
        as(manager).when().get(PATH).then().statusCode(200).body("state", equalTo(expected));
    }

    private void dismiss() {
        as(manager).when().delete(PATH).then().statusCode(204);
    }

    /** Waits for the first exit, and long enough to see a second one. */
    private List<Boolean> exits() {
        try {
            for (int i = 0; i < 50 && restart.exits().isEmpty(); i++) {
                Thread.sleep(100);
            }
            Thread.sleep(200);
        } catch (InterruptedException e) {
            throw new IllegalStateException(e);
        }
        return restart.exits();
    }

    private static ValidatableResponse reset(String token, String password) {
        return as(token).contentType("application/json").body(Map.of("password", password))
                .when().post(PATH).then();
    }

    private static RequestSpecification as(String token) {
        return given().header("Authorization", "Bearer " + token);
    }

    private List<?> stored() {
        return entityManager.createNativeQuery("SELECT concat_ws(' ', state, username, address, attempts)"
                + " FROM factory_reset r JOIN manager_user u ON u.id = r.user_id").getResultList();
    }

    private void execute(String sql) {
        QuarkusTransaction.requiringNew().run(() -> entityManager.createNativeQuery(sql).executeUpdate());
    }
}
