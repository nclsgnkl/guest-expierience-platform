package de.gxp.factoryreset.control;

import java.io.IOException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Duration;
import java.util.regex.Pattern;

import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.configuration.Configuration;
import org.jboss.logging.Logger;
import org.postgresql.ds.PGSimpleDataSource;

import de.gxp.audit.control.AuditControl;

/**
 * Exchanges the schema in use for a freshly migrated one that holds nothing but the account that
 * asked for it. Whatever a migration creates is covered without a list of tables.
 *
 * <p>All or nothing: the fresh schema is filled beside the one in use, and one transaction carries
 * the account over, drops the old schema and puts the fresh one in its place. The request lies in
 * the old schema and goes with it.
 *
 * <p>Uses connections of its own, not the pool's: theirs see one schema only, and their limits for
 * waiting must not stay behind in the pool.
 */
final class FactoryReset {

    /** Outlasts the locks of a killed predecessor, whose connections the database notices late. */
    static final Duration LOCK_TIMEOUT = Duration.ofSeconds(60);

    static final int MAX_ATTEMPTS = 3;
    static final String FRESH_SCHEMA = "gxp_factory_reset";

    private static final Logger LOG = Logger.getLogger(FactoryReset.class);
    private static final String SCHEMA = "public";
    private static final Duration STATEMENT_TIMEOUT = Duration.ofMinutes(5);
    private static final Duration TRANSACTION_TIMEOUT = Duration.ofMinutes(15);

    /** Files.createTempFile with one of the app's prefixes. */
    private static final Pattern TEMP_FILE = Pattern.compile("gxp-[a-z]+-\\d+\\.[a-z.]+");

    private static final String LOCK_OLD_TABLES = """
            DO $$ BEGIN
                EXECUTE (SELECT 'LOCK TABLE ' || string_agg(format('%I.%I', schemaname, tablename), ', ')
                        || ' IN SHARE MODE' FROM pg_tables WHERE schemaname = 'public');
            END $$""";

    /** Extensions are no content and no migration would create them again: they change over first. */
    private static final String EXCHANGE_SCHEMAS = """
            DO $$
            DECLARE
                extension name;
                previous_owner name := (SELECT pg_get_userbyid(nspowner) FROM pg_namespace WHERE nspname = 'public');
            BEGIN
                FOR extension IN SELECT extname FROM pg_extension WHERE extnamespace = 'public'::regnamespace LOOP
                    EXECUTE format('ALTER EXTENSION %I SET SCHEMA gxp_factory_reset', extension);
                END LOOP;
                DROP SCHEMA public CASCADE;
                ALTER SCHEMA gxp_factory_reset RENAME TO public;
                EXECUTE format('ALTER SCHEMA public OWNER TO %I', previous_owner);
                GRANT USAGE ON SCHEMA public TO PUBLIC;
            END $$""";

    private final Configuration migrations;
    private final String url;
    private final String username;
    private final String password;
    private final Path tempDirectory;
    private final Duration lockTimeout;
    /** For the log. */
    private String step;

    FactoryReset(Configuration migrations, String url, String username, String password, Path tempDirectory,
            Duration lockTimeout) {
        this.migrations = migrations;
        this.url = url;
        this.username = username;
        this.password = password;
        this.tempDirectory = tempDirectory;
        this.lockTimeout = lockTimeout;
    }

    /** Never throws: whatever goes wrong, the box starts, with the old data. */
    void runIfRequested() {
        try {
            if (!requested()) {
                return;
            }
        } catch (SQLException e) {
            failed("looking for a request", e);
            return;
        }
        try {
            // Without a durable count, a reset that kills the box would be tried for ever.
            if (!countAttempt()) {
                LOG.errorf("Factory reset: given up after %d attempts", MAX_ATTEMPTS);
                giveUp();
                return;
            }
        } catch (SQLException e) {
            failed("counting the attempt", e);
            return;
        }
        LOG.info("Factory reset: started");
        try {
            removeTempFiles();
            step = "preparing";
            createFreshSchema();
            exchange();
            LOG.info("Factory reset: done");
        } catch (Exception e) {
            failed(step, e);
            giveUp();
        }
    }

    private boolean requested() throws SQLException {
        try (Connection database = connect(SCHEMA); Statement statement = database.createStatement();
                ResultSet row = statement.executeQuery("SELECT 1 FROM factory_reset WHERE state = 'requested'")) {
            return row.next();
        }
    }

    /** @return false when all attempts are used up */
    private boolean countAttempt() throws SQLException {
        try (Connection database = connect(SCHEMA); PreparedStatement update = database.prepareStatement(
                "UPDATE factory_reset SET attempts = attempts + 1 WHERE state = 'requested' AND attempts < ?")) {
            update.setInt(1, MAX_ATTEMPTS);
            return update.executeUpdate() == 1;
        }
    }

    private void createFreshSchema() throws SQLException {
        try (Connection database = connect(SCHEMA); Statement statement = database.createStatement()) {
            statement.execute("DROP SCHEMA IF EXISTS " + FRESH_SCHEMA + " CASCADE");
            // Not left to Flyway, which would note it in its history.
            statement.execute("CREATE SCHEMA " + FRESH_SCHEMA);
        }
    }

    private void exchange() throws SQLException {
        try (Connection database = connect(SCHEMA)) {
            database.setAutoCommit(false);
            try (Statement statement = database.createStatement()) {
                statement.execute("SET LOCAL transaction_timeout = " + TRANSACTION_TIMEOUT.toMillis());
                // Keeps a migration that names the schema in use from changing it.
                statement.execute(LOCK_OLD_TABLES);
                step = "migrating";
                migrateFreshSchema();
                step = "carrying the account over";
                carryOver(database);
                step = "exchanging the schemas";
                statement.execute(EXCHANGE_SCHEMAS);
                database.commit();
            } catch (SQLException | RuntimeException e) {
                rollBack(database, e);
                throw e;
            }
        }
    }

    private void migrateFreshSchema() {
        Flyway.configure().configuration(migrations)
                .dataSource(dataSource(FRESH_SCHEMA))
                .defaultSchema(FRESH_SCHEMA).schemas(FRESH_SCHEMA)
                .load().migrate();
    }

    /** The account with its second factor, and who has asked for the reset. */
    private static void carryOver(Connection database) throws SQLException {
        long oldUser;
        try (Statement statement = database.createStatement(); ResultSet request = statement.executeQuery(
                "SELECT user_id FROM public.factory_reset WHERE state = 'requested'")) {
            if (!request.next()) {
                throw new IllegalStateException("the request is gone");
            }
            oldUser = request.getLong(1);
        }
        String userColumns = columns(database, "manager_user", "id");
        long user;
        try (PreparedStatement insert = database.prepareStatement("INSERT INTO gxp_factory_reset.manager_user ("
                + userColumns + ") SELECT " + userColumns
                + " FROM public.manager_user WHERE id = ? AND active RETURNING id")) {
            insert.setLong(1, oldUser);
            try (ResultSet row = insert.executeQuery()) {
                if (!row.next()) {
                    throw new IllegalStateException("the account is gone or inactive");
                }
                user = row.getLong(1);
            }
        }
        String codeColumns = columns(database, "manager_recovery_code", "id", "user_id");
        try (PreparedStatement insert = database.prepareStatement(
                "INSERT INTO gxp_factory_reset.manager_recovery_code (user_id, " + codeColumns + ") SELECT ?, "
                        + codeColumns + " FROM public.manager_recovery_code WHERE user_id = ? ORDER BY id")) {
            insert.setLong(1, user);
            insert.setLong(2, oldUser);
            insert.executeUpdate();
        }
        try (PreparedStatement insert = database.prepareStatement("""
                INSERT INTO gxp_factory_reset.audit_entry
                    (occurred_at, actor, address, via_proxy, action, entity, entity_id)
                SELECT r.requested_at, u.username, r.address, false, ?, ?, u.username
                FROM public.factory_reset r, gxp_factory_reset.manager_user u""")) {
            insert.setString(1, AuditControl.ACTION_FACTORY_RESET);
            insert.setString(2, AuditControl.ENTITY_USER);
            if (insert.executeUpdate() != 1) {
                throw new IllegalStateException("not exactly one account");
            }
        }
    }

    /** All but the named ones, so that a column added later is carried over, too. */
    private static String columns(Connection database, String table, String... except) throws SQLException {
        try (PreparedStatement query = database.prepareStatement("""
                SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) FROM pg_attribute
                WHERE attrelid = to_regclass(?) AND attnum > 0 AND NOT attisdropped AND attgenerated = ''
                    AND attname <> ALL (?)""")) {
            query.setString(1, SCHEMA + "." + table);
            query.setArray(2, database.createArrayOf("text", except));
            try (ResultSet row = query.executeQuery()) {
                row.next();
                return row.getString(1);
            }
        }
    }

    private static void rollBack(Connection database, Exception cause) {
        try {
            database.rollback();
        } catch (SQLException e) {
            cause.addSuppressed(e); // the connection is lost, and the transaction with it
        }
    }

    private void giveUp() {
        try (Connection database = connect(SCHEMA); Statement statement = database.createStatement()) {
            int marked = statement.executeUpdate(
                    "UPDATE factory_reset SET state = 'failed' WHERE state = 'requested'");
            if (marked == 0) {
                // Only the answer to the commit was lost: the request went with the old data.
                LOG.info("Factory reset: done after all");
            }
            statement.execute("DROP SCHEMA IF EXISTS " + FRESH_SCHEMA + " CASCADE");
        } catch (SQLException e) {
            failed("noting the failure", e);
        }
    }

    /** What downloads that were cut off have left behind. */
    private void removeTempFiles() {
        try (DirectoryStream<Path> files = Files.newDirectoryStream(tempDirectory,
                file -> TEMP_FILE.matcher(file.getFileName().toString()).matches()
                        && Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS))) {
            for (Path file : files) {
                Files.deleteIfExists(file);
            }
        } catch (IOException | RuntimeException e) {
            failed("removing temporary files", e);
        }
    }

    private Connection connect(String schema) throws SQLException {
        return dataSource(schema).getConnection();
    }

    private PGSimpleDataSource dataSource(String schema) {
        PGSimpleDataSource dataSource = new PGSimpleDataSource();
        dataSource.setURL(url);
        dataSource.setUser(username);
        dataSource.setPassword(password);
        dataSource.setCurrentSchema(schema);
        dataSource.setOptions("-c lock_timeout=" + lockTimeout.toMillis()
                + " -c statement_timeout=" + STATEMENT_TIMEOUT.toMillis());
        dataSource.setLogServerErrorDetail(false);
        return dataSource;
    }

    /** Step and kind of the error only: a message can quote a row. */
    private static void failed(String step, Exception error) {
        String kind = error.getClass().getSimpleName();
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            if (cause instanceof SQLException sql && sql.getSQLState() != null) {
                kind += " " + sql.getSQLState();
                break;
            }
        }
        LOG.errorf("Factory reset: %s failed (%s)", step, kind);
    }
}
