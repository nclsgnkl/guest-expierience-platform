package de.gxp.onboarding;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;

import javax.sql.DataSource;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;

/** V27 on a fresh box and on boxes that are in use, in a schema of its own. */
@QuarkusTest
class OnboardingMigrationTest {

    private static final String SCHEMA = "onboarding_migration";

    @Inject
    DataSource dataSource;

    @BeforeEach
    void migrateToV26() throws SQLException {
        execute("drop schema if exists " + SCHEMA + " cascade");
        migrateTo("26");
    }

    @AfterEach
    void dropSchema() throws SQLException {
        execute("drop schema if exists " + SCHEMA + " cascade");
    }

    @Test
    void aFreshBoxIsNew() throws SQLException {
        assertEquals("new {}", migrated());
    }

    @Test
    void aBoxWithARenamedPropertyIsFinished() throws SQLException {
        execute("update " + SCHEMA + ".property set name = 'Haus am See'");

        assertEquals("finished {}", migrated());
    }

    @Test
    void aBoxWithAStayIsFinished() throws SQLException {
        execute("insert into " + SCHEMA + ".stay (room_id, display_name, check_in, check_out, status)"
                + " select id, 'Gast', now(), now() + interval '1 day', 'BOOKED' from " + SCHEMA + ".room");

        assertEquals("finished {}", migrated());
    }

    @Test
    void aBoxWithAScreenIsFinished() throws SQLException {
        execute("insert into " + SCHEMA + ".device (room_id, name, token_hash, created_at)"
                + " select id, 'Tablet', 'hash', now() from " + SCHEMA + ".room");

        assertEquals("finished {}", migrated());
    }

    private String migrated() throws SQLException {
        migrateTo("27");
        try (Connection connection = dataSource.getConnection(); Statement statement = connection.createStatement();
                ResultSet row = statement.executeQuery("select state || ' ' || steps from " + SCHEMA
                        + ".onboarding")) {
            row.next();
            return row.getString(1);
        }
    }

    private void migrateTo(String version) {
        Flyway.configure().dataSource(dataSource).schemas(SCHEMA)
                .locations("filesystem:src/main/resources/db/migration")
                .target(version).load().migrate();
    }

    private void execute(String sql) throws SQLException {
        try (Connection connection = dataSource.getConnection(); Statement statement = connection.createStatement()) {
            statement.execute(sql);
        }
    }
}
