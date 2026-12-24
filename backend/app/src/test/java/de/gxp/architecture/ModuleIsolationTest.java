package de.gxp.architecture;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.MatchResult;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.dataformat.yaml.YAMLFactory;

/**
 * The core never references a module; a module sees only the SPI, its own
 * generated API and DTOs, and {@code ApiErrors}. A text scan of the main
 * sources, comments included.
 */
class ModuleIsolationTest {

    private static final Pattern GXP_REFERENCE = Pattern.compile("\\bde\\.gxp(?:\\.\\w+)+");

    @Test
    void aModuleReferencesOnlyTheSpiItsOwnContractAndApiErrors() throws IOException {
        List<String> violations = new ArrayList<>();
        for (String module : FeaturePackages.modules()) {
            String own = "de.gxp.modules." + module + ".";
            List<String> allowedTypes = new ArrayList<>(contractNames(module));
            allowedTypes.add("de.gxp.infrastructure.http.ApiErrors");
            for (Path file : sourcesIn(FeaturePackages.directory("modules." + module))) {
                for (String reference : referencesIn(file)) {
                    if (!reference.startsWith("de.gxp.modulespi.") && !(reference + ".").startsWith(own)
                            && !allowedTypes.contains(reference)) {
                        violations.add(file + " references " + reference);
                    }
                }
            }
        }
        assertTrue(violations.isEmpty(), String.join("\n", violations));
    }

    @Test
    void nothingOutsideTheModulesNamesAModule() throws IOException {
        List<String> names = new ArrayList<>();
        for (String module : FeaturePackages.modules()) {
            contractNames(module).forEach(name -> names.add(name.substring(name.lastIndexOf('.') + 1)));
        }
        Pattern moduleName = Pattern.compile("\\bde\\.gxp\\.modules\\.|\\b(?:" + String.join("|", names) + ")\\b");
        Path modules = FeaturePackages.directory("modules");
        List<String> violations = new ArrayList<>();
        for (Path file : sourcesIn(FeaturePackages.directory(""))) {
            Matcher matcher = moduleName.matcher(Files.readString(file));
            if (!file.startsWith(modules) && matcher.find()) {
                violations.add(file + " names " + matcher.group());
            }
        }
        assertTrue(violations.isEmpty(), String.join("\n", violations));
    }

    @Test
    void theSpiDependsOnNothingOfTheApp() throws IOException {
        for (Path file : sourcesIn(FeaturePackages.directory("modulespi"))) {
            for (String reference : referencesIn(file)) {
                assertTrue((reference + ".").startsWith("de.gxp.modulespi."), file + " references " + reference);
            }
        }
    }

    /** The generated types of one module's contract fragment. */
    private static List<String> contractNames(String module) throws IOException {
        Path fragment = FeaturePackages.moduleRoot().resolve("../../api/modules/" + module + ".yaml");
        if (module.equals("umgebung") && Files.notExists(fragment)) {
            return List.of(); // its contract is still to come
        }
        List<String> names = new ArrayList<>();
        new ObjectMapper(new YAMLFactory()).readTree(Files.readString(fragment))
                .path("components").path("schemas").fieldNames()
                .forEachRemaining(schema -> names.add("de.gxp.api.model." + schema));
        assertFalse(names.isEmpty(), fragment + " declares no schema");
        names.add("de.gxp.api.ManagerModule" + Character.toUpperCase(module.charAt(0)) + module.substring(1)
                + "Api");
        return names;
    }

    private static List<String> referencesIn(Path file) throws IOException {
        return GXP_REFERENCE.matcher(Files.readString(file)).results().map(MatchResult::group).toList();
    }

    private static List<Path> sourcesIn(Path directory) throws IOException {
        try (Stream<Path> paths = Files.walk(directory)) {
            List<Path> files = paths.filter(path -> path.toString().endsWith(".java")).toList();
            assertFalse(files.isEmpty(), "no sources under " + directory);
            return files;
        }
    }
}
