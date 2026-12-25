package de.gxp.property;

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

/** V22 on a property that already has its options, in a schema of its own. */
@QuarkusTest
class SystemAppearanceMigrationTest {

    private static final String SCHEMA = "system_appearance_migration";
    private static final String OPTIONS = SCHEMA + ".property_appearance_option";

    @Inject
    DataSource dataSource;

    @BeforeEach
    void migrateToV21() throws SQLException {
        execute("drop schema if exists " + SCHEMA + " cascade");
        migrateTo("21");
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

    private String offered() throws SQLException {
        return text("select string_agg(mode, ' ' order by sort_index) from " + OPTIONS);
    }

    @Test
    void systemBecomesTheLastOptionAndTheDefaultStays() throws SQLException {
        execute("update " + OPTIONS + " set sort_index = 7 where mode = 'light'");

        migrateTo("22");

        assertEquals("dark light system", offered());
        assertEquals("light", text("select default_appearance from " + SCHEMA + ".property"));
    }

    @Test
    void aPropertyThatOffersOnlyOneAppearanceStaysAsItIs() throws SQLException {
        execute("delete from " + OPTIONS + " where mode = 'dark'");

        migrateTo("22");

        assertEquals("light", offered());
    }

    @Test
    void aPropertyThatAlreadyOffersSystemStaysAsItIs() throws SQLException {
        execute("insert into " + OPTIONS + " values (1, 'system', 'phosphorGearSix', -1)");

        migrateTo("22");

        assertEquals("system light dark", offered());
        assertEquals("phosphorGearSix", text("select icon from " + OPTIONS + " where mode = 'system'"));
    }
}
