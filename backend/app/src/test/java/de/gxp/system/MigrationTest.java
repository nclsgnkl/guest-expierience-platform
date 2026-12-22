package de.gxp.system;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/**
 * Asserts Flyway applied the V1 baseline in the Dev Services database
 * (REQ-205, REQ-215): schema history has a successful V1 entry and the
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
        // backend-domain-config (REQ-302): boot reaches V3; V1 stays untouched
        Number applied = (Number) entityManager
                .createNativeQuery("SELECT count(*) FROM flyway_schema_history"
                        + " WHERE version IN ('2', '3') AND success = true")
                .getSingleResult();
        assertEquals(2L, applied.longValue(), "V2 (domain) and V3 (credential) must both be applied");
    }

    @Test
    void flywayHeadIsV10InfoModuleContent() {
        // The head is pinned as a LITERAL on purpose: a migration cannot be
        // added silently, and updating this line is the conscious step.
        // sidebar-catalogue-overflow (REQ-903, REQ-910) added V8 (data only,
        // no DDL) and module-content (REQ-968) added V10 (DDL only, ships NO
        // seed rows — REQ-975: an upgraded instance renders exactly what it
        // rendered before). remove-update-channel (2026-12-22) moved the
        // two update-channel migrations to attic/update-channel/ and shifted
        // the three migrations after them down two version numbers each, so
        // the head is now this one rather than two higher — see
        // attic/update-channel/RESTORE.md for the one-way renumbering rule
        // and the exact old-to-new mapping.
        // What V8 actually inserts is asserted in
        // de.gxp.menu.CatalogueExpansionTest, and V9's effect in
        // de.gxp.menu.MandatoryMenuItemTest, not here: this class shares the
        // suite's database and has no @AfterEach, so an enablement assertion
        // would be order-dependent (02-design.md §3.3).
        // Still pinned below: auth-hardening's V5-V7 and V4 shipping no seeds.
        String head = (String) entityManager
                .createNativeQuery("SELECT version FROM flyway_schema_history"
                        + " WHERE success = true ORDER BY installed_rank DESC LIMIT 1")
                .getSingleResult();
        assertEquals("10", head, "Flyway head must be V10 (info module content)");
        Number moduleTables = (Number) entityManager
                .createNativeQuery("SELECT count(*) FROM information_schema.tables"
                        + " WHERE table_name IN ('info_module_row', 'info_module_row_translation')")
                .getSingleResult();
        assertEquals(2L, moduleTables.longValue(), "V10 adds the two info module content tables");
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

    @Test
    void adminCredentialTableIsGoneAndTheFirstUserIsSeededByCode() {
        // V5 dropped admin_credential (REQ-607) …
        Number oldTable = (Number) entityManager
                .createNativeQuery("SELECT count(*) FROM information_schema.tables"
                        + " WHERE table_name = 'admin_credential'")
                .getSingleResult();
        assertEquals(0L, oldTable.longValue(), "V5 must drop admin_credential");
        // … and ships manager_user WITHOUT a seed row; in the test profile
        // FirstUserSeeder wrote exactly one on startup (REQ-608)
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
