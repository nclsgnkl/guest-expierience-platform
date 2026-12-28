package de.gxp.factoryreset.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.logging.LogRecord;

import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.callback.Callback;
import org.flywaydb.core.api.callback.Context;
import org.flywaydb.core.api.callback.Event;
import org.flywaydb.core.api.configuration.Configuration;
import org.flywaydb.core.api.configuration.FluentConfiguration;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.postgresql.ds.PGSimpleDataSource;

import de.gxp.infrastructure.testsupport.LogSweep;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;

/** The reset of a box in use, in databases of its own beside the suite's. */
@QuarkusTest
class FactoryResetTest {

    private static final String BOX = "factory_reset_box";
    private static final String UNUSED_BOX = "factory_reset_unused_box";

    @Inject
    Flyway flyway;

    @ConfigProperty(name = "quarkus.datasource.jdbc.url")
    String url;

    @ConfigProperty(name = "quarkus.datasource.username")
    String username;

    @ConfigProperty(name = "quarkus.datasource.password")
    String password;

    @TempDir
    Path migrations;

    @TempDir
    Path tempDirectory;

    private final LogSweep logs = new LogSweep();

    @BeforeEach
    void aBoxInUse() throws SQLException {
        createDatabase(BOX);
        migrate(BOX);
        execute(BOX, """
                UPDATE property SET name = 'Haus Geheim';
                UPDATE room SET display_name = 'Zimmer Geheim';
                INSERT INTO stay (room_id, display_name, check_in, check_out, status)
                    SELECT id, 'Gast Geheim', now(), now() + interval '1 day', 'BOOKED' FROM room;
                INSERT INTO device (room_id, name, token_hash, created_at)
                    SELECT id, 'Tablet', 'geheim-token', now() FROM room;
                UPDATE onboarding SET state = 'finished';
                INSERT INTO manager_user (id, username, password_hash, active, created_at, updated_at) VALUES
                    (3, 'colleague', 'geheim-other', true, now(), now()),
                    (4, 'former', 'geheim-former', false, now(), now());
                INSERT INTO manager_user (id, username, password_hash, created_at, updated_at, totp_secret,
                        totp_confirmed_at, totp_last_step)
                    VALUES (7, 'host', 'geheim-hash', '2026-01-02Z', '2026-02-03Z', 'geheim-totp', '2026-03-04Z', 42);
                INSERT INTO manager_recovery_code (user_id, code_hash, used_at) VALUES
                    (3, 'geheim-code-0', null), (7, 'geheim-code-1', '2026-04-05Z'), (7, 'geheim-code-2', null);
                INSERT INTO audit_entry (occurred_at, actor, address, via_proxy, action, entity)
                    VALUES (now(), 'colleague', '192.168.1.9', false, 'update', 'property');
                UPDATE update_channel SET auto_update_enabled = false, apply_at = '06:30',
                    last_check_outcome = 'update-available', available_version = '1.0.1',
                    available_manifest = 'geheim', manual_requested_version = '1.0.1', manual_requested_at = now();
                """);
        logs.start();
    }

    @AfterEach
    void dropDatabases() throws SQLException {
        logs.stop();
        for (LogRecord record : logs.records()) {
            String line = record.getMessage() + " " + Arrays.toString(record.getParameters());
            assertFalse(line.toLowerCase().contains("geheim") || line.contains("192.168.") || record.getThrown() != null,
                    "nothing of the box may be logged: " + line);
        }
        execute("postgres", "DROP DATABASE IF EXISTS " + BOX + " WITH (FORCE)");
        execute("postgres", "DROP DATABASE IF EXISTS " + UNUSED_BOX + " WITH (FORCE)");
    }

    @Test
    void afterwardsTheBoxIsLikeAnUnusedOneButForTheAccountAndOneAuditEntry() throws SQLException {
        execute(BOX, """
                CREATE TABLE left_by_a_module (id bigserial PRIMARY KEY, room_id bigint REFERENCES room (id));
                CREATE VIEW left_view AS SELECT display_name FROM room;
                CREATE SEQUENCE left_sequence;
                CREATE TYPE left_type AS ENUM ('a');
                CREATE FUNCTION left_function() RETURNS int LANGUAGE sql AS 'SELECT 1';
                """);
        request(7);

        reset().runIfRequested();

        createDatabase(UNUSED_BOX);
        migrate(UNUSED_BOX);
        Map<String, List<String>> expected = contents(UNUSED_BOX);
        Map<String, List<String>> actual = contents(BOX);
        for (String different : List.of("manager_user", "manager_recovery_code", "audit_entry")) {
            expected.remove(different);
            actual.remove(different);
            expected.get("sequences").removeIf(sequence -> sequence.startsWith(different));
            actual.get("sequences").removeIf(sequence -> sequence.startsWith(different));
        }
        assertEquals(expected, actual);
        assertEquals(List.of("1 host geheim-hash t geheim-totp 42 2026-01-02 2026-02-03 2026-03-04"), rows(BOX, """
                SELECT concat_ws(' ', id, username, password_hash, active, totp_secret, totp_last_step,
                    (created_at AT TIME ZONE 'UTC')::date, (updated_at AT TIME ZONE 'UTC')::date,
                    (totp_confirmed_at AT TIME ZONE 'UTC')::date) FROM manager_user"""));
        assertEquals(List.of("1 1 geheim-code-1 t", "2 1 geheim-code-2 f"), rows(BOX,
                "SELECT concat_ws(' ', id, user_id, code_hash, used_at IS NOT NULL) FROM manager_recovery_code"
                        + " ORDER BY id"));
        assertEquals(List.of("host 192.168.1.7 f factory-reset user host 2026-05-06"), rows(BOX, """
                SELECT concat_ws(' ', actor, address, via_proxy, action, entity, entity_id, field,
                    (occurred_at AT TIME ZONE 'UTC')::date) FROM audit_entry"""));
    }

    @Test
    void updatesAreAutomaticAtFourAgainAndNoneWaits() throws SQLException {
        request(7);

        reset().runIfRequested();

        assertEquals(List.of("t 04:00:00 never-checked"), rows(BOX, """
                SELECT concat_ws(' ', auto_update_enabled, apply_at, last_check_outcome, available_version,
                    manual_requested_version, manual_requested_at) FROM update_channel"""));
    }

    /** A new table that belongs to an account has to be carried over, or left behind on purpose. */
    @Test
    void nothingButTheRecoveryCodesBelongsToAnAccount() throws SQLException {
        assertEquals(List.of("manager_recovery_code"), rows(BOX,
                "SELECT DISTINCT conrelid::regclass::text FROM pg_constraint"
                        + " WHERE contype = 'f' AND confrelid = 'manager_user'::regclass"));
    }

    @Test
    void theNextStartDoesNotResetAgainAndLaterMigrationsRun() throws Exception {
        request(7);
        reset().runIfRequested();
        execute(BOX, "UPDATE property SET name = 'Neues Haus'");
        Map<String, List<String>> before = contents(BOX);

        reset().runIfRequested();
        assertEquals(0, migrate(BOX), "all migrations count as applied");

        assertEquals(before, contents(BOX));
        addMigration("V9000__later.sql", """
                CREATE TABLE later (id bigserial PRIMARY KEY, room_id bigint NOT NULL REFERENCES room (id));
                INSERT INTO later (room_id) SELECT id FROM room;
                ALTER TABLE property ADD COLUMN later text;
                """);
        assertEquals(1, migrate(BOX));
        execute(BOX, "INSERT INTO room (code, display_name) VALUES ('2', 'Zimmer 2')");
        assertEquals(List.of("1", "2"), rows(BOX, "SELECT id FROM room ORDER BY id"));
        assertThrows(SQLException.class, () -> execute(BOX, "INSERT INTO later (room_id) VALUES (99)"));
    }

    @Test
    void extensionsStayUsable() throws SQLException {
        execute(BOX, "CREATE EXTENSION citext; CREATE TABLE left_by_a_module (word citext)");
        request(7);

        reset().runIfRequested();

        assertEquals("Meine Unterkunft", propertyName());
        assertEquals(List.of("t"), rows(BOX, "SELECT 'A'::citext = 'a'::citext"));
        assertEquals(List.of("public"), rows(BOX,
                "SELECT extnamespace::regnamespace FROM pg_extension WHERE extname = 'citext'"));
    }

    @Test
    void withoutARequestNothingHappens() throws SQLException {
        execute(BOX, "CREATE SCHEMA gxp_factory_reset");
        Map<String, List<String>> before = contents(BOX);

        reset().runIfRequested();

        assertEquals(before, contents(BOX));
    }

    @Test
    void aFailedRequestIsNotTriedAgain() throws SQLException {
        request(7);
        execute(BOX, "UPDATE factory_reset SET state = 'failed', attempts = 1");
        Map<String, List<String>> before = contents(BOX);

        reset().runIfRequested();

        assertEquals(before, contents(BOX));
    }

    @Test
    void aFailingMigrationLeavesEverythingAsItWas() throws Exception {
        addMigration("V9000__only_works_once.sql", """
                CREATE TABLE halfway (id int);
                DO $$ BEGIN
                    IF current_schema() <> 'public' THEN RAISE EXCEPTION 'broken'; END IF;
                END $$;
                """);
        migrate(BOX);

        assertFailsAndKeepsEverything(7);
    }

    /** The tables in use are out of reach for the migrations, whatever those name. */
    @Test
    void aMigrationThatNamesTheSchemaInUseCannotChangeIt() throws Exception {
        execute(BOX, "CREATE TABLE renewed (id int); INSERT INTO renewed VALUES (1)");
        addMigration("V9000__renew.sql", """
                DROP TABLE IF EXISTS public.renewed;
                CREATE TABLE public.renewed (id int);
                """);
        migrate(BOX);
        execute(BOX, "INSERT INTO renewed VALUES (2)");

        assertFailsAndKeepsEverything(7);
    }

    /** After the old tables are gone and before the commit. */
    @Test
    void aFailingExchangeLeavesEverythingAsItWas() throws SQLException {
        execute(BOX, """
                CREATE SCHEMA sabotage;
                CREATE FUNCTION sabotage.refuse() RETURNS event_trigger LANGUAGE plpgsql AS
                    $$ BEGIN RAISE EXCEPTION 'no'; END $$;
                CREATE EVENT TRIGGER refuse ON ddl_command_start WHEN TAG IN ('ALTER SCHEMA')
                    EXECUTE FUNCTION sabotage.refuse();
                """);

        assertFailsAndKeepsEverything(7);
    }

    @Test
    void aLockThatIsNotReleasedLeavesEverythingAsItWas() throws SQLException {
        try (Connection other = dataSource(BOX).getConnection(); Statement statement = other.createStatement()) {
            other.setAutoCommit(false);
            statement.execute("UPDATE room SET display_name = display_name");

            assertFailsAndKeepsEverything(7);
        }
    }

    @Test
    void withoutTheAccountNothingIsReset() throws SQLException {
        assertFailsAndKeepsEverything(99);
    }

    @Test
    void anInactiveAccountIsNoWayBackInSoNothingIsReset() throws SQLException {
        assertFailsAndKeepsEverything(4);
    }

    @Test
    void anInterruptedResetIsMadeUpForByTheNextStart() throws SQLException {
        request(7);
        List<String> attemptsDuringTheWork = new ArrayList<>();

        assertThrows(PowerCut.class,
                () -> resetWith(cutThePowerAfter("1.0.0.007", attemptsDuringTheWork)).runIfRequested());

        assertEquals(List.of("1"), attemptsDuringTheWork, "counted before the work begins");
        assertEquals("requested 1", request());
        assertEquals("Haus Geheim", propertyName());
        assertEquals(List.of("1"), rows(BOX, "SELECT count(*) FROM pg_namespace WHERE nspname = 'gxp_factory_reset'"));

        reset().runIfRequested();

        assertEquals("Meine Unterkunft", propertyName());
        assertEquals("", request());
        assertNoFreshSchema();
    }

    @Test
    void theThirdAttemptIsTheLast() throws SQLException {
        request(7);
        for (int attempt = 1; attempt <= 3; attempt++) {
            assertThrows(PowerCut.class,
                    () -> resetWith(cutThePowerAfter("1.0.0.001", new ArrayList<>())).runIfRequested());
            assertEquals("requested " + attempt, request());
        }

        reset().runIfRequested();

        assertEquals("failed 3", request());
        assertEquals("Haus Geheim", propertyName());
        assertNoFreshSchema();
    }

    @Test
    void theThirdAttemptCanSucceed() throws SQLException {
        request(7);
        execute(BOX, "UPDATE factory_reset SET attempts = 2");

        reset().runIfRequested();

        assertEquals("Meine Unterkunft", propertyName());
        assertEquals("", request());
    }

    @Test
    void leftDownloadsAreRemovedAndOtherFilesAreNot() throws Exception {
        Path download = Files.createTempFile(tempDirectory, "gxp-places-", ".osm.pbf");
        Path other = Files.createFile(tempDirectory.resolve("gxp-notes.txt"));

        reset().runIfRequested();
        assertTrue(Files.exists(download), "without a request nothing is removed");

        request(7);
        reset().runIfRequested();
        assertFalse(Files.exists(download));
        assertTrue(Files.exists(other));
    }

    private void assertFailsAndKeepsEverything(long user) throws SQLException {
        request(user);
        Map<String, List<String>> before = contents(BOX);

        reset().runIfRequested();

        assertEquals("failed 1", request());
        Map<String, List<String>> after = contents(BOX);
        assertNotEquals(before.remove("factory_reset"), after.remove("factory_reset"));
        assertEquals(before, after);
        assertNoFreshSchema();
    }

    private void assertNoFreshSchema() throws SQLException {
        assertEquals(List.of("0"),
                rows(BOX, "SELECT count(*) FROM pg_namespace WHERE nspname = 'gxp_factory_reset'"));
    }

    private FactoryReset reset() {
        return resetWith(configuration());
    }

    private FactoryReset resetWith(Configuration configuration) {
        return new FactoryReset(configuration, urlOf(BOX), username, password, tempDirectory, Duration.ofSeconds(1));
    }

    private void request(long user) throws SQLException {
        execute(BOX, "INSERT INTO factory_reset (id, state, user_id, address, requested_at)"
                + " VALUES (1, 'requested', " + user + ", '192.168.1.7', '2026-05-06Z')");
    }

    /** State and attempts, empty without a request. */
    private String request() throws SQLException {
        return String.join("", rows(BOX, "SELECT state || ' ' || attempts FROM factory_reset"));
    }

    private String propertyName() throws SQLException {
        return rows(BOX, "SELECT name FROM property").getFirst();
    }

    /** Quarkus' own configuration, and what a test has added to the migrations. */
    private FluentConfiguration configuration() {
        FluentConfiguration configuration = Flyway.configure().configuration(flyway.getConfiguration());
        if (migrations.toFile().list().length > 0) {
            configuration = Flyway.configure()
                    .locations("filesystem:src/main/resources/db/migration", "filesystem:" + migrations);
        }
        return configuration;
    }

    private void addMigration(String name, String sql) throws IOException {
        Files.writeString(migrations.resolve(name), sql);
    }

    private int migrate(String database) {
        return configuration().dataSource(dataSource(database)).load().migrate().migrationsExecuted;
    }

    private void createDatabase(String name) throws SQLException {
        execute("postgres", "DROP DATABASE IF EXISTS " + name + " WITH (FORCE)");
        execute("postgres", "CREATE DATABASE " + name);
    }

    private String urlOf(String database) {
        return url.replaceFirst("^(jdbc:postgresql://[^/]+/)[^?]+", "$1" + database);
    }

    private PGSimpleDataSource dataSource(String database) {
        PGSimpleDataSource dataSource = new PGSimpleDataSource();
        dataSource.setURL(urlOf(database));
        dataSource.setUser(username);
        dataSource.setPassword(password);
        return dataSource;
    }

    private void execute(String database, String sql) throws SQLException {
        try (Connection connection = dataSource(database).getConnection();
                Statement statement = connection.createStatement()) {
            statement.execute(sql);
        }
    }

    private List<String> rows(String database, String sql) throws SQLException {
        try (Connection connection = dataSource(database).getConnection();
                Statement statement = connection.createStatement(); ResultSet result = statement.executeQuery(sql)) {
            List<String> rows = new ArrayList<>();
            while (result.next()) {
                rows.add(result.getString(1));
            }
            return rows;
        }
    }

    /** Everything in the database but times: the rows by table, and how the schemas are built. */
    private Map<String, List<String>> contents(String database) throws SQLException {
        Map<String, List<String>> contents = new TreeMap<>();
        for (String table : rows(database, "SELECT tablename FROM pg_tables WHERE schemaname = 'public'")) {
            contents.put(table, rows(database, "SELECT (to_jsonb(t) - 'execution_time')::text FROM public." + table
                    + " t ORDER BY 1").stream()
                    .map(row -> row.replaceAll("\"\\d{4}-\\d\\d-\\d\\dT[^\"]+\"", "\"<time>\"")).toList());
        }
        contents.put("sequences", rows(database,
                "SELECT concat_ws(' ', sequencename, last_value) FROM pg_sequences ORDER BY 1"));
        contents.put("schemas", rows(database, "SELECT concat_ws(' ', nspname, pg_get_userbyid(nspowner), nspacl)"
                + " FROM pg_namespace WHERE nspname !~ '^pg_' ORDER BY 1"));
        contents.put("relations", rows(database, """
                SELECT concat_ws(' ', c.oid::regclass, relkind, pg_get_userbyid(relowner), relacl,
                    pg_get_serial_sequence(CASE WHEN relkind = 'r' THEN c.oid::regclass::text END, a.attname),
                    a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull, a.attidentity, a.attstorage,
                    pg_get_expr(d.adbin, d.adrelid), CASE WHEN relkind = 'i' THEN pg_get_indexdef(c.oid) END)
                FROM pg_class c LEFT JOIN pg_attribute a ON a.attrelid = c.oid AND attnum > 0 AND NOT attisdropped
                    LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
                WHERE relnamespace::regnamespace::text !~ '^(pg_|information_schema)' ORDER BY 1"""));
        contents.put("constraints", rows(database, """
                SELECT concat_ws(' ', conrelid::regclass, conname, convalidated, pg_get_constraintdef(oid))
                FROM pg_constraint WHERE connamespace::regnamespace::text !~ '^(pg_|information_schema)' ORDER BY 1"""));
        contents.put("functions", rows(database, "SELECT oid::regprocedure::text FROM pg_proc"
                + " WHERE pronamespace::regnamespace::text !~ '^(pg_|information_schema)' ORDER BY 1"));
        contents.put("types", rows(database, "SELECT oid::regtype::text FROM pg_type"
                + " WHERE typnamespace::regnamespace::text !~ '^(pg_|information_schema)' ORDER BY 1"));
        return contents;
    }

    private Configuration cutThePowerAfter(String version, List<String> attempts) {
        return configuration().callbacks(new Callback() {
            @Override
            public boolean supports(Event event, Context context) {
                return event == Event.AFTER_EACH_MIGRATE;
            }

            @Override
            public boolean canHandleInTransaction(Event event, Context context) {
                return true;
            }

            @Override
            public void handle(Event event, Context context) {
                if (version.equals(context.getMigrationInfo().getVersion().getVersion())) {
                    try {
                        attempts.addAll(rows(BOX, "SELECT attempts FROM factory_reset"));
                    } catch (SQLException e) {
                        throw new IllegalStateException(e);
                    }
                    throw new PowerCut();
                }
            }

            @Override
            public String getCallbackName() {
                return "power cut";
            }
        });
    }

    /** An Error, which the reset does not deal with: like a kill it leaves everything where it is. */
    private static final class PowerCut extends Error {
    }
}
