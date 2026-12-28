package de.gxp.system;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import javax.sql.DataSource;

import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.exception.FlywayValidateException;
import org.junit.jupiter.api.Test;

import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** The migrations and what they leave in a new database. */
@QuarkusTest
class MigrationTest {

    private static final Pattern NAME = Pattern.compile("V(\\d+\\.\\d+\\.\\d+)\\.(\\d{3})__[a-z0-9_]+\\.sql");

    @Inject
    EntityManager entityManager;

    @Inject
    DataSource dataSource;

    @Inject
    Flyway flyway;

    /** V, the product version, a number from 001 on for each product version, and what it is about. */
    @Test
    void everyMigrationIsNamedAfterTheProductVersionAndNumberedWithinIt() throws IOException {
        Map<String, List<Integer>> numbers = new TreeMap<>();
        try (Stream<Path> files = Files.list(Path.of("src/main/resources/db/migration"))) {
            for (String file : files.map(path -> path.getFileName().toString()).sorted().toList()) {
                Matcher name = NAME.matcher(file);
                assertTrue(name.matches(), file + " is not named like V1.0.0.001__description.sql");
                numbers.computeIfAbsent(name.group(1), version -> new ArrayList<>())
                        .add(Integer.valueOf(name.group(2)));
            }
        }
        numbers.forEach((version, found) -> assertEquals(IntStream.rangeClosed(1, found.size()).boxed().toList(),
                found, "the numbers of " + version));
    }

    /** A literal on purpose: a migration cannot be added silently. */
    @Test
    void theNewestMigrationIsTheUpdateChannel() {
        assertEquals("1.0.0.012", entityManager
                .createNativeQuery("SELECT version FROM flyway_schema_history"
                        + " WHERE success ORDER BY installed_rank DESC LIMIT 1")
                .getSingleResult());
    }

    /**
     * During alpha migrations are replaced, and a box that has the former ones must be set up anew:
     * the app must not start on them, nor touch them. With the app's own settings for Flyway.
     */
    @Test
    void aDatabaseWithOtherMigrationsIsRefusedAndStaysAsItIs() throws SQLException {
        String schema = "former_migrations";
        Flyway onSchema = flywayOn(schema);
        execute("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
        try {
            onSchema.migrate();
            execute("UPDATE " + schema + ".flyway_schema_history SET version = installed_rank"
                    + " WHERE version IS NOT NULL");
            execute("DROP TABLE " + schema + ".update_channel");
            String history = "SELECT string_agg(h::text, ' ' ORDER BY installed_rank) FROM " + schema
                    + ".flyway_schema_history h";
            Object before = entityManager.createNativeQuery(history).getSingleResult();

            assertThrows(FlywayValidateException.class, onSchema::migrate);

            assertEquals(before, entityManager.createNativeQuery(history).getSingleResult());
            assertEquals(0L, entityManager.createNativeQuery("SELECT count(*) FROM pg_tables WHERE schemaname = '"
                    + schema + "' AND tablename = 'update_channel'").getSingleResult());
        } finally {
            execute("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
        }
    }

    /** In a schema of its own: other tests go through the guided setup in the one of the app. */
    @Test
    void aNewBoxStartsWithTheGuidedSetup() throws SQLException {
        String schema = "new_box";
        execute("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
        try {
            flywayOn(schema).migrate();
            assertEquals("new {}", entityManager
                    .createNativeQuery("SELECT state || ' ' || steps FROM " + schema + ".onboarding")
                    .getSingleResult());
        } finally {
            execute("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
        }
    }

    private Flyway flywayOn(String schema) {
        return Flyway.configure().configuration(flyway.getConfiguration())
                .dataSource(dataSource).defaultSchema(schema).schemas(schema).load();
    }

    private void execute(String sql) throws SQLException {
        try (Connection connection = dataSource.getConnection(); Statement statement = connection.createStatement()) {
            statement.execute(sql);
        }
    }

    @Test
    void aNewDatabaseHoldsOneInstanceAndNeitherScreensNorRecoveryCodes() {
        assertEquals(1L, count("instance_info"));
        assertEquals(0L, count("device"));
        assertEquals(0L, count("manager_recovery_code"));
    }

    private Object count(String table) {
        return entityManager.createNativeQuery("SELECT count(*) FROM " + table).getSingleResult();
    }

    /**
     * The backups leave out the rows of {@code transit_*} and {@code surroundings_tile}
     * (gxp-updater.sh, backend/README.md). A foreign key from anywhere else to one of them
     * would be violated when a backup is restored.
     */
    @Test
    void nothingInABackupPointsToATableThatIsLeftOut() {
        String leftOut = "(%1$s LIKE 'transit\\_%%' OR %1$s = 'surroundings_tile')";
        List<?> broken = entityManager
                .createNativeQuery("SELECT source.relname || '.' || c.conname || ' -> ' || target.relname"
                        + " FROM pg_constraint c JOIN pg_class source ON source.oid = c.conrelid"
                        + " JOIN pg_class target ON target.oid = c.confrelid WHERE c.contype = 'f'"
                        + " AND " + leftOut.formatted("target.relname") + " AND NOT " + leftOut.formatted("source.relname"))
                .getResultList();
        assertEquals(List.of(), broken, "a restore would fail on these foreign keys");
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

    /** The migrations create no account; FirstUserSeeder writes the one at the start. */
    @Test
    void theFirstAccountIsWrittenByTheAppNotByAMigration() {
        @SuppressWarnings("unchecked")
        List<Object[]> rows = entityManager
                .createNativeQuery("SELECT username, password_hash, active FROM manager_user")
                .getResultList();
        assertEquals(1, rows.size(), "the seeder must have written exactly one account");
        assertEquals("admin", rows.get(0)[0], "gxp.admin.username is unset in %test — the default applies");
        assertTrue(String.valueOf(rows.get(0)[1]).startsWith("pbkdf2-sha256$"), "hash, never the plain value");
        assertEquals(Boolean.TRUE, rows.get(0)[2]);
    }
}
