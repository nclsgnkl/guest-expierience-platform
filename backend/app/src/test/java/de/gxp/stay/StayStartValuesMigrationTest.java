package de.gxp.stay;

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

/** V23 on a box that already has a stay, in a schema of its own. */
@QuarkusTest
class StayStartValuesMigrationTest {

    private static final String SCHEMA = "stay_start_values_migration";

    @Inject
    DataSource dataSource;

    @BeforeEach
    void migrateToV22() throws SQLException {
        execute("drop schema if exists " + SCHEMA + " cascade");
        migrateTo("22");
    }

    @AfterEach
    void dropSchema() throws SQLException {
        execute("drop schema if exists " + SCHEMA + " cascade");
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

    private String text(String query) throws SQLException {
        try (Connection connection = dataSource.getConnection(); Statement statement = connection.createStatement();
                ResultSet row = statement.executeQuery(query)) {
            row.next();
            return row.getString(1);
        }
    }

    @Test
    void storedValuesBecomeTheGuestsChoiceAndThePropertyGetsItsTimes() throws SQLException {
        execute("insert into " + SCHEMA + ".stay"
                + " (room_id, display_name, check_in, check_out, language, appearance, status)"
                + " select id, 'Gast', now(), now() + interval '1 day', 'en', 'dark', 'BOOKED' from " + SCHEMA + ".room");

        migrateTo("23");

        assertEquals("en dark - -", text("select concat_ws(' ', guest_language, guest_appearance,"
                + " coalesce(start_language, '-'), coalesce(start_appearance, '-')) from " + SCHEMA + ".stay"));
        assertEquals("15:00:00 11:00:00", text("select default_check_in_time || ' ' || default_check_out_time from "
                + SCHEMA + ".property"));
    }
}
