package de.gxp.modules.surroundings.control;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;

import javax.sql.DataSource;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;

/** V26 on a property that has the module set up under its old name, in a schema of its own. */
@QuarkusTest
class RenameMigrationTest {

    private static final String SCHEMA = "surroundings_rename_migration";

    @Inject
    DataSource dataSource;

    @BeforeEach
    void migrateToV25() throws SQLException {
        execute("drop schema if exists " + SCHEMA + " cascade");
        migrateTo("25");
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

    /** In the schema of this test. */
    private void execute(String... statements) throws SQLException {
        try (Connection connection = dataSource.getConnection(); Statement statement = connection.createStatement()) {
            String before = connection.getSchema();
            connection.setSchema(SCHEMA);
            try {
                for (String sql : statements) {
                    statement.execute(sql);
                }
            } finally {
                connection.setSchema(before);
            }
        }
    }

    private List<String> rows(String query) throws SQLException {
        try (Connection connection = dataSource.getConnection(); Statement statement = connection.createStatement()) {
            String before = connection.getSchema();
            connection.setSchema(SCHEMA);
            try (ResultSet result = statement.executeQuery(query)) {
                List<String> rows = new ArrayList<>();
                while (result.next()) {
                    rows.add(result.getString(1));
                }
                return rows;
            } finally {
                connection.setSchema(before);
            }
        }
    }

    @Test
    void theSettingsAndTheLoadedDataStayUnderTheNewName() throws SQLException {
        execute("insert into menu_item_config (menu_item_key, enabled, sort_index) values ('umgebung', false, 5)",
                "insert into action_card_config (sort_index, module_key, card_key) values (0, 'umgebung', 'card')",
                "insert into widget_config (sort_index, module_key, widget_key) values (0, 'umgebung', 'widget')",
                "insert into module_content values ('umgebung', 1, '{\"signature\": {\"de\": \"Huber\"}}')",
                "insert into asset (id, mime_type, byte_size, width, height, sha256, kind, data)"
                        + " values (3, 'image/png', 0, 1, 1, '', 'PLACE', '')",
                "insert into module_image values ('umgebung', 3)",
                "insert into audit_entry (occurred_at, address, via_proxy, action, entity, entity_id)"
                        + " values (now(), '::1', false, 'replace', 'module-content', 'umgebung')",
                "insert into umgebung_part (part, status, started_at, tried, attempts)"
                        + " values ('places', 'finished', now(), 'area', 0)",
                "insert into umgebung_tile values (1, 2, 3, '')",
                "insert into umgebung_place (id, name, search, category, lat, lon, gone)"
                        + " values ('node/1', 'Cafe', 'cafe', 'cafes', 49, 12, false)");

        migrateTo("26");

        assertEquals(List.of("surroundings /surroundings Umgebung Nearby"), rows(
                "select d.key || ' ' || d.route || ' ' || de.label || ' ' || en.label from menu_item_definition d"
                        + " join menu_item_definition_translation de on de.key = d.key and de.language = 'de'"
                        + " join menu_item_definition_translation en on en.key = d.key and en.language = 'en'"
                        + " where d.key in ('umgebung', 'surroundings')"));
        assertEquals(List.of("surroundings false 5"), rows("select menu_item_key || ' ' || enabled || ' '"
                + " || sort_index from menu_item_config where menu_item_key in ('umgebung', 'surroundings')"));
        assertEquals(List.of("surroundings"), rows("select module_key from action_card_config"
                + " where card_key = 'card'"));
        assertEquals(List.of("surroundings"), rows("select module_key from widget_config"
                + " where widget_key = 'widget'"));
        assertEquals(List.of("surroundings 1 Huber"), rows("select menu_item_key || ' ' || schema_version || ' '"
                + " || (content -> 'signature' ->> 'de') from module_content"));
        assertEquals(List.of("surroundings 3"), rows("select menu_item_key || ' ' || asset_id from module_image"));
        assertEquals(List.of("surroundings"), rows("select entity_id from audit_entry"));
        assertEquals(List.of("places"), rows("select part from surroundings_part"));
        assertEquals(List.of("3"), rows("select y from surroundings_tile"));
        assertEquals(List.of("Cafe"), rows("select name from surroundings_place"));
    }
}
