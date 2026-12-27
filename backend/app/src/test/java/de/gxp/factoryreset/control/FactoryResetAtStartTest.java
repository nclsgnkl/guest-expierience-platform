package de.gxp.factoryreset.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import de.gxp.infrastructure.testsupport.ManagerFixtures;
import de.gxp.update.ManifestServer;
import io.quarkus.test.common.QuarkusTestResourceLifecycleManager;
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

    /** The updater would still act on the file, whatever has become of the row. */
    @Test
    void anUpdateRequestedByHandIsForgottenWithItsFile() {
        assertEquals(List.of("true 04:00:00"), texts("SELECT concat_ws(' ', cast(auto_update_enabled as text),"
                + " cast(apply_at as text), manual_requested_version) FROM update_channel"));
        assertFalse(Files.exists(UpdateRequestFile.DESIRED));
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

        @Override
        public List<TestResourceEntry> testResources() {
            return List.of(new TestResourceEntry(UpdateRequestFile.class));
        }
    }

    /** The request that the box has written before the reset. */
    public static class UpdateRequestFile implements QuarkusTestResourceLifecycleManager {

        static final Path DESIRED = Path.of("target/update-exchange-factory-reset/desired-update.json");

        @Override
        public Map<String, String> start() {
            try {
                Files.createDirectories(DESIRED.getParent());
                Files.writeString(DESIRED, Files.readString(ManifestServer.fixtures().resolve("desired-update.json"))
                        .replace("\"auto\"", "\"manual\""));
            } catch (IOException e) {
                throw new IllegalStateException(e);
            }
            return Map.of("gxp.update.exchange-dir", DESIRED.getParent().toString());
        }

        @Override
        public void stop() {
            // the box has removed it
        }
    }
}
