package de.gxp.modules.surroundings.control;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.List;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import javax.sql.DataSource;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;

import de.gxp.api.model.SurroundingsAdoptedPlaceDto;
import de.gxp.api.model.SurroundingsModuleContentDto;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;

/** V21 on a property that already has places, in a schema of its own. */
@QuarkusTest
class AdoptedPlacesMigrationTest {

    private static final String SCHEMA = "adopted_places_migration";

    private static final String KEPT = """
            "position": {"lat": 49.0188, "lon": 12.0935}, "automaticUpdates": false,
            "signature": {"de": "Familie Huber", "en": "The Hubers"},
            "ownPlaces": [{"id": "own/00000000-0000-4000-8000-000000000001", "name": "Museum", "category": "culture",
              "lat": 49.01, "lon": 12.09, "address": "Markt 1", "phone": null,
              "extras": {"note": {"de": "Klein"}, "images": [7], "recommended": true, "partner": false, "link": null,
                "benefit": {"offer": {"de": "10 %"}, "redemption": {"de": "Karte"}, "lastDay": "2027-01-31"}}}]
            """;
    private static final String PLACES = """
            [{"place": "node/1", "extras": {"note": {"de": "Gut", "en": "Good"}, "images": [3, 4],
               "recommended": true, "partner": true, "link": "https://example.org", "benefit": null}},
             {"place": "way/2", "extras": {"note": {}, "images": [], "recommended": false, "partner": false,
               "link": null, "benefit": null}}]
            """;

    @Inject
    DataSource dataSource;

    @Inject
    ObjectMapper mapper;

    @BeforeEach
    void migrateToV20() throws SQLException {
        execute("drop schema if exists " + SCHEMA + " cascade");
        migrateTo("20");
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

    private void store(String module, String content) throws SQLException {
        execute("insert into " + SCHEMA + ".module_content values ('" + module + "', 1, '" + content + "')");
    }

    /** With the version it is stored under. */
    private String stored(String module) throws SQLException {
        try (Connection connection = dataSource.getConnection(); Statement statement = connection.createStatement();
                ResultSet row = statement.executeQuery("select schema_version, content from " + SCHEMA
                        + ".module_content where menu_item_key = '" + module + "'")) {
            row.next();
            assertEquals(1, row.getInt(1));
            return row.getString(2);
        }
    }

    private String text(String query) throws SQLException {
        try (Connection connection = dataSource.getConnection(); Statement statement = connection.createStatement();
                ResultSet row = statement.executeQuery(query)) {
            row.next();
            return row.getString(1);
        }
    }

    private void assertSame(String expected, String actual) throws JsonProcessingException {
        assertEquals(mapper.readTree(expected), mapper.readTree(actual));
    }

    @Test
    void additionsBecomeAdoptedPlacesAndNothingTheManagerWroteIsLost() throws Exception {
        store("umgebung", "{" + KEPT + ", \"categories\": [\"bars\", \"cafes\"], \"hiddenPlaces\": [\"node/9\"],"
                + " \"additions\": " + PLACES + "}");
        store("wlan", "{\"categories\": [], \"additions\": []}");

        migrateTo("21");

        assertSame("{" + KEPT + ", \"adoptedPlaces\": " + PLACES + "}", stored("umgebung"));
        assertSame("{\"categories\": [], \"additions\": []}", stored("wlan"));
        SurroundingsModuleContentDto content = mapper.readValue(stored("umgebung"), SurroundingsModuleContentDto.class);
        assertEquals("Gut", content.getAdoptedPlaces().get(0).getExtras().getNote().get("de"));
        assertEquals("way/2", content.getAdoptedPlaces().get(1).getPlace());
    }

    /** Hiding won over adding, and its note and images are no reason to show the place now. */
    @Test
    void aPlaceTheManagerHadHiddenStaysOutOfSight() throws Exception {
        execute("insert into " + SCHEMA + ".asset (id, mime_type, byte_size, width, height, sha256, kind, data)"
                + " select id, 'image/png', 0, 1, 1, '', 'PLACE', '' from generate_series(3, 7) id");
        store("umgebung", "{" + KEPT + ", \"categories\": [], \"hiddenPlaces\": [\"node/1\", \"node/9\"],"
                + " \"additions\": " + PLACES + "}");
        execute("insert into " + SCHEMA + ".module_image values ('umgebung', 3), ('umgebung', 4), ('umgebung', 7)");

        migrateTo("21");

        SurroundingsModuleContentDto content = mapper.readValue(stored("umgebung"), SurroundingsModuleContentDto.class);
        assertEquals(List.of("way/2"), content.getAdoptedPlaces().stream().map(SurroundingsAdoptedPlaceDto::getPlace)
                .toList());
        assertEquals(1, content.getOwnPlaces().size());
        // those of the hidden place can be deleted again
        assertEquals("7", text("select string_agg(asset_id::text, ' ') from " + SCHEMA + ".module_image"));
    }

    @Test
    void theOrderOfTheAdditionsStays() throws Exception {
        String places = IntStream.of(5, 3, 9, 1).mapToObj(i -> "{\"place\": \"node/" + i + "\"}")
                .collect(Collectors.joining(", "));
        store("umgebung", "{\"additions\": [" + places + "], \"hiddenPlaces\": [\"node/3\"]}");

        migrateTo("21");

        assertSame("{\"adoptedPlaces\": [{\"place\": \"node/5\"}, {\"place\": \"node/9\"},"
                + " {\"place\": \"node/1\"}]}", stored("umgebung"));
    }

    @Test
    void contentWithoutAnyAdditionHasNoAdoptedPlace() throws Exception {
        store("umgebung", "{" + KEPT + ", \"categories\": [], \"hiddenPlaces\": [], \"additions\": []}");

        migrateTo("21");

        assertSame("{" + KEPT + ", \"adoptedPlaces\": []}", stored("umgebung"));
    }
}
