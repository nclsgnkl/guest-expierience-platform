package de.gxp.system;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/**
 * Asserts Flyway applied the V1 baseline in the Dev Services database:
 * schema history has a successful V1 entry and the
 * seeded single-row table holds exactly one row.
 */
@QuarkusTest
class MigrationTest {

    @Inject
    EntityManager entityManager;

    @Test
    void flywayAppliedV1Baseline() {
        Number applied = (Number) entityManager
                .createNativeQuery("SELECT count(*) FROM flyway_schema_history"
                        + " WHERE version = '1' AND success = true")
                .getSingleResult();
        assertTrue(applied.longValue() >= 1, "V1 migration not recorded as applied");
    }

    @Test
    void instanceInfoHoldsExactlyTheSeededRow() {
        Number rows = (Number) entityManager
                .createNativeQuery("SELECT count(*) FROM instance_info")
                .getSingleResult();
        assertEquals(1L, rows.longValue(), "instance_info must hold exactly the one seeded row");
    }

    @Test
    void flywayAppliedTheDomainMigrationsV2AndV3() {
        // boot reaches V3; V1 stays untouched
        Number applied = (Number) entityManager
                .createNativeQuery("SELECT count(*) FROM flyway_schema_history"
                        + " WHERE version IN ('2', '3') AND success = true")
                .getSingleResult();
        assertEquals(2L, applied.longValue(), "V2 (domain) and V3 (credential) must both be applied");
    }

    @Test
    void flywayHeadIsV29UpdateChannel() {
        // The head is pinned as a LITERAL on purpose: a migration cannot be
        // added silently, and updating this line is the conscious step.
        // What V8 and V9 do is asserted in de.gxp.menu, not here: this class
        // shares the suite's database and has no @AfterEach, so an enablement
        // assertion would be order-dependent.
        String head = (String) entityManager
                .createNativeQuery("SELECT version FROM flyway_schema_history"
                        + " WHERE success = true ORDER BY installed_rank DESC LIMIT 1")
                .getSingleResult();
        assertEquals("29", head, "Flyway head must be V29 (the update channel)");
        java.util.List<?> contentTables = entityManager
                .createNativeQuery("SELECT table_name FROM information_schema.tables"
                        + " WHERE table_name IN ('module_content', 'info_module_row',"
                        + " 'info_module_row_translation')")
                .getResultList();
        assertEquals(java.util.List.of("module_content"), contentTables,
                "V11 replaces the info module's tables with the one content table");
        Number totpColumns = (Number) entityManager
                .createNativeQuery("SELECT count(*) FROM information_schema.columns"
                        + " WHERE table_name = 'manager_user'"
                        + " AND column_name IN ('totp_secret', 'totp_confirmed_at', 'totp_last_step')")
                .getSingleResult();
        assertEquals(3L, totpColumns.longValue(), "V6 adds the three TOTP columns");
        Number codeRows = (Number) entityManager
                .createNativeQuery("SELECT count(*) FROM manager_recovery_code")
                .getSingleResult();
        assertEquals(0L, codeRows.longValue(), "a fresh instance has no recovery codes");
        Number devices = (Number) entityManager
                .createNativeQuery("SELECT count(*) FROM device")
                .getSingleResult();
        assertEquals(0L, devices.longValue(), "V4 ships no seeds — a fresh instance has zero devices");
    }

    /**
     * The backups leave out the rows of {@code transit_*} and {@code surroundings_tile}
     * (gxp-updater.sh, backend/README.md). A foreign key from anywhere else to one of them
     * would be violated when a backup is restored.
     */
    @Test
    void nothingInABackupPointsToATableThatIsLeftOut() {
        String leftOut = "(%1$s LIKE 'transit\\_%%' OR %1$s = 'surroundings_tile')";
        java.util.List<?> broken = entityManager
                .createNativeQuery("SELECT source.relname || '.' || c.conname || ' -> ' || target.relname"
                        + " FROM pg_constraint c JOIN pg_class source ON source.oid = c.conrelid"
                        + " JOIN pg_class target ON target.oid = c.confrelid WHERE c.contype = 'f'"
                        + " AND " + leftOut.formatted("target.relname") + " AND NOT " + leftOut.formatted("source.relname"))
                .getResultList();
        assertEquals(java.util.List.of(), broken, "a restore would fail on these foreign keys");
    }

    @Test
    void updateChannelHoldsTheOneSeededRowWithItsDefaults() {
        Object[] row = (Object[]) entityManager
                .createNativeQuery("SELECT id, auto_update_enabled, apply_at::text, last_check_outcome,"
                        + " available_version, available_manifest FROM update_channel")
                .getSingleResult();
        assertEquals(1, ((Number) row[0]).intValue());
        assertEquals(Boolean.TRUE, row[1]);
        assertEquals("04:00:00", row[2]);
        assertEquals("never-checked", row[3]);
        assertEquals(null, row[4]);
        assertEquals(null, row[5]);
    }

    @Test
    void adminCredentialTableIsGoneAndTheFirstUserIsSeededByCode() {
        // V5 dropped admin_credential …
        Number oldTable = (Number) entityManager
                .createNativeQuery("SELECT count(*) FROM information_schema.tables"
                        + " WHERE table_name = 'admin_credential'")
                .getSingleResult();
        assertEquals(0L, oldTable.longValue(), "V5 must drop admin_credential");
        // … and ships manager_user WITHOUT a seed row; in the test profile
        // FirstUserSeeder wrote exactly one on startup
        @SuppressWarnings("unchecked")
        java.util.List<Object[]> rows = entityManager
                .createNativeQuery("SELECT username, password_hash, active FROM manager_user")
                .getResultList();
        assertEquals(1, rows.size(), "the seeder must have written exactly one account");
        assertEquals("admin", rows.get(0)[0], "gxp.admin.username is unset in %test — the default applies");
        assertTrue(String.valueOf(rows.get(0)[1]).startsWith("pbkdf2-sha256$"), "hash, never the plain value");
        assertEquals(Boolean.TRUE, rows.get(0)[2]);
    }
}
