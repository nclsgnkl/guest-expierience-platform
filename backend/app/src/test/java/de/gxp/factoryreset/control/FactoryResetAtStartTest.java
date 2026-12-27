package de.gxp.factoryreset.control;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import de.gxp.infrastructure.testsupport.ManagerFixtures;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** A whole start with a requested reset and without GXP_ADMIN_PASSWORD. */
@QuarkusTest
@TestProfile(FactoryResetAtStartTest.RequestedReset.class)
class FactoryResetAtStartTest {

    @Inject
    EntityManager entityManager;

    @Test
    void theBoxStartsFreshAndTheAccountLogsInWithItsPassword() {
        assertEquals(List.of("Meine Unterkunft"), texts("SELECT name FROM property"));
        assertEquals(List.of("host"), texts("SELECT username FROM manager_user"));
        assertEquals(List.of("factory-reset"), texts("SELECT action FROM audit_entry"));

        ManagerFixtures.login("host", ManagerFixtures.PASSWORD);
    }

    private List<?> texts(String sql) {
        return entityManager.createNativeQuery(sql).getResultList();
    }

    public static class RequestedReset implements QuarkusTestProfile {

        @Override
        public Map<String, String> getConfigOverrides() {
            return Map.of(
                    // a database of its own, not the one the other tests have used
                    "quarkus.datasource.devservices.db-name", "factory_reset_at_start",
                    "quarkus.flyway.locations", "db/migration,db/factory-reset-boot",
                    "gxp.admin.password", "");
        }
    }
}
