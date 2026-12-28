package de.gxp.update.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.nio.file.Files;
import java.util.List;

import org.junit.jupiter.api.Test;

import de.gxp.update.ManifestServer;

class SemanticVersionTest {

    private static int compare(String a, String b) {
        return SemanticVersion.parse(a).compareTo(SemanticVersion.parse(b));
    }

    /** The updater and sign-manifest.sh read the same table: backend/updater/test/parse.sh. */
    @Test
    void knowsAndOrdersTheVersionsOfTheSharedTable() throws IOException {
        int orders = 0;
        int refusals = 0;
        for (String line : Files.readAllLines(ManifestServer.fixtures().resolve("versions.txt"))) {
            if (line.isBlank() || line.startsWith("#")) {
                continue;
            }
            String[] words = line.split(" ");
            if (words.length == 2 && words[0].equals("refused")) {
                assertThrows(IllegalArgumentException.class, () -> SemanticVersion.parse(words[1]), line);
                refusals++;
            } else {
                assertTrue(words.length == 3 && words[1].equals("<"), line);
                assertTrue(compare(words[0], words[2]) < 0, line);
                assertTrue(compare(words[2], words[0]) > 0, line + ", the other way round");
                assertEquals(0, compare(words[0], words[0]), line);
                assertEquals(0, compare(words[2], words[2]), line);
                orders++;
            }
        }
        assertTrue(orders > 20 && refusals > 10, "the table was read");
    }

    @Test
    void garbageIsRejectedWithoutEchoingIt() {
        for (String bad : List.of("", "1.1.0; rm -rf /", "1.0.0-a b", "1.0.0-5\n")) {
            IllegalArgumentException e = assertThrows(IllegalArgumentException.class, () -> SemanticVersion.parse(bad), bad);
            assertFalse(e.getMessage().contains("rm"), "the message must not carry the input");
        }
        assertThrows(IllegalArgumentException.class, () -> SemanticVersion.parse(null));
    }

    @Test
    void roundTripsThroughToString() {
        assertEquals("1.0.0-SNAPSHOT", SemanticVersion.parse("1.0.0-SNAPSHOT").toString());
        assertEquals("1.0.0-63", SemanticVersion.parse("1.0.0-63").toString());
        assertEquals("2.10.3", SemanticVersion.parse("2.10.3").toString());
    }
}
