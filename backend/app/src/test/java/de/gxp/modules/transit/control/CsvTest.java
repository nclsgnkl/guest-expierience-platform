package de.gxp.modules.transit.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

import org.junit.jupiter.api.Test;

class CsvTest {

    private static Csv csv(String text) throws IOException {
        return new Csv(new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8)), 64);
    }

    @Test
    void readsQuotedFieldsAndFindsColumnsByHeaderAfterAByteOrderMark() throws IOException {
        try (Csv csv = csv("\uFEFFstop_name,extra,stop_id\r\n"
                + "\"Markt, \"\"Nord\"\"\",,a\r\n"
                + "\r\n"
                + "\"two\nlines\",x,b\n"
                + "short")) {
            int name = csv.require("stop_name");
            int id = csv.require("stop_id");

            assertTrue(csv.next());
            assertEquals("Markt, \"Nord\"", csv.get(name));
            assertEquals("a", csv.get(id));
            assertTrue(csv.next());
            assertEquals("two\nlines", csv.get(name));
            assertEquals("b", csv.get(id));
            assertTrue(csv.next());
            assertEquals("short", csv.get(name));
            assertEquals("", csv.get(id));
            assertEquals("", csv.get(csv.column("absent")));
            assertFalse(csv.next());
        }
    }

    @Test
    void refusesAnOverlongRecordAndAnOpenQuote() throws IOException {
        try (Csv csv = csv("a\n" + "x".repeat(65) + "\n")) {
            assertThrows(GtfsException.class, csv::next);
        }
        try (Csv csv = csv("a\n\"open\n")) {
            assertThrows(GtfsException.class, csv::next);
        }
    }
}
