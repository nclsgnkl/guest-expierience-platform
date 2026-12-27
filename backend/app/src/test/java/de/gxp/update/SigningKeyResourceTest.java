package de.gxp.update;

import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;

/**
 * No PRIVATE key may exist anywhere under the shipped resources, the updater
 * or the release tools. Plain JUnit: reads the repository, not the classpath.
 */
class SigningKeyResourceTest {

    @Test
    void noPrivateKeyExistsUnderShippedResourcesTheUpdaterOrTheTools() throws IOException {
        Path module = ManifestServer.moduleRoot();
        List<Path> roots = List.of(module.resolve("src/main/resources"), module.resolve("../updater").normalize(),
                module.resolve("../../tools/update").normalize());
        List<String> offenders = new ArrayList<>();
        for (Path root : roots) {
            assertTrue(Files.isDirectory(root), "expected directory: " + root);
            try (Stream<Path> files = Files.walk(root)) {
                for (Path file : files.filter(Files::isRegularFile).toList()) {
                    if (new String(Files.readAllBytes(file), StandardCharsets.ISO_8859_1).contains("PRIVATE KEY")) {
                        offenders.add(module.relativize(file).toString());
                    }
                }
            }
        }
        assertTrue(offenders.isEmpty(), "a private key block is present in: " + offenders);
    }
}
