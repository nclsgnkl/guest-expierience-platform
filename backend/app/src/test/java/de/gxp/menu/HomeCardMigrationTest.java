package de.gxp.menu;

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

/** V13 on a property that already has cards, in a schema of its own. */
@QuarkusTest
class HomeCardMigrationTest {

    private static final String SCHEMA = "home_card_migration";

    @Inject
    DataSource dataSource;

    @BeforeEach
    void migrateToV12() throws SQLException {
        execute("drop schema if exists " + SCHEMA + " cascade");
        migrateTo("12");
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

    private void execute(String... statements) throws SQLException {
        try (Connection connection = dataSource.getConnection(); Statement statement = connection.createStatement()) {
            for (String sql : statements) {
                statement.execute(sql);
            }
        }
    }

    private void card(String room, int sortIndex, String target) throws SQLException {
        String roomId = room == null ? "null" : "(select id from " + SCHEMA + ".room where code = '" + room + "')";
        execute("with card as (insert into " + SCHEMA + ".action_card_config"
                + " (room_id, sort_index, icon, target_menu_item_key)"
                + " values (" + roomId + ", " + sortIndex + ", 'phosphorKey', '" + target + "') returning id)"
                + " insert into " + SCHEMA + ".action_card_config_translation"
                + " select id, 'de', 'Titel', 'Text' from card");
    }

    @Test
    void theFirstWlanCardOfEachScopeBecomesTheModulesAndTheOthersGo() throws SQLException {
        execute("insert into " + SCHEMA + ".room (code, display_name) values ('own', 'own'), ('inherits', 'inherits')");
        card(null, 0, "info");
        card(null, 1, "wlan");
        card(null, 2, "umgebung");
        card(null, 3, "wlan");
        card("own", 2, "wlan");
        card("own", 3, "info");
        // nothing of its own is left, so it gets the property's
        card("inherits", 0, "info");

        migrateTo("13");

        List<String> cards = new ArrayList<>();
        try (Connection connection = dataSource.getConnection();
                Statement statement = connection.createStatement();
                ResultSet rows = statement.executeQuery("select coalesce(r.code, 'property'), c.sort_index,"
                        + " c.module_key, c.card_key from " + SCHEMA + ".action_card_config c"
                        + " left join " + SCHEMA + ".room r on r.id = c.room_id order by 1")) {
            while (rows.next()) {
                cards.add(rows.getString(1) + " " + rows.getInt(2) + " " + rows.getString(3) + "/"
                        + rows.getString(4));
            }
        }
        assertEquals(List.of("own 0 wlan/guest-wifi", "property 0 wlan/guest-wifi"), cards);
    }
}
