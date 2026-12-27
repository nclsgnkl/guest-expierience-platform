package de.gxp.update.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.GeneralSecurityException;
import java.security.KeyPairGenerator;
import java.security.PublicKey;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import de.gxp.update.ManifestServer;
import de.gxp.update.TestSigningKeys;

/**
 * The keys in the repository. The owner adds the key files later, so the checks
 * also pass while there are none. Plain JUnit: reads the repository, not the
 * classpath.
 */
class SigningKeyResourceTest {

    private static final List<String> KEY_FILES = List.of("int-public-keys.pem", "stable-public-keys.pem");
    private static final Set<String> TEST_PRIVATE_KEYS = Set.of(
            "backend/app/src/test/resources/update/test-signing-private-key.pem",
            "backend/app/src/test/resources/update/test-signing-private-key-2.pem");
    /** PEM armour of any kind, or a bare Ed25519 key: its PKCS#8 form always starts like this (split, or this file matches). */
    private static final Pattern PRIVATE_KEY = Pattern.compile(
            "-----BEGIN ([A-Z0-9]+ )*PRIVATE KEY-----|MC4CAQAwBQYDK2Vw" + "BCIE");

    private final Path module = ManifestServer.moduleRoot();

    @Test
    void theShippedKeyFilesAreSound() throws Exception {
        assertEquals(List.of(), problems(module.resolve("src/main/resources/update")));
    }

    @Test
    void twoFilesWithTwoOwnKeysEachAreSoundAndSoIsOneFile(@TempDir Path directory) throws Exception {
        write(directory, "int", newKey(), newKey());
        assertEquals(List.of(), problems(directory));
        write(directory, "stable", newKey(), newKey());
        assertEquals(List.of(), problems(directory));
    }

    @Test
    void aWrongNumberOfKeysASharedKeyATestKeyAndAnUnknownFileAreFound(@TempDir Path directory) throws Exception {
        PublicKey shared = newKey();
        write(directory, "int", shared);
        assertEquals(List.of("int-public-keys.pem: 1 different keys"), problems(directory));
        write(directory, "int", shared, shared);
        assertEquals(List.of("int-public-keys.pem: 1 different keys"), problems(directory));
        write(directory, "int", shared, newKey(), newKey());
        assertEquals(List.of("int-public-keys.pem: 3 different keys"), problems(directory));

        write(directory, "int", newKey(), shared);
        write(directory, "stable", shared, newKey());
        assertEquals(List.of("a key is in both files"), problems(directory));

        write(directory, "stable", newKey(), TestSigningKeys.publicKey2());
        assertEquals(List.of("stable-public-keys.pem: a test key"), problems(directory));

        write(directory, "stable", newKey(), newKey());
        write(directory, "beta", newKey(), newKey());
        assertEquals(List.of("beta-public-keys.pem: not a key file of a channel"), problems(directory));
    }

    @Test
    void theOnlyPrivateKeysInTheRepositoryAreTheTestKeys() throws Exception {
        Path root = module.resolve("../..").normalize();
        // tracked files and those about to be: everything git does not ignore
        Process git = new ProcessBuilder("git", "ls-files", "-z", "--cached", "--others", "--exclude-standard")
                .directory(root.toFile()).redirectError(ProcessBuilder.Redirect.DISCARD).start();
        String[] files = new String(git.getInputStream().readAllBytes(), StandardCharsets.UTF_8).split("\0");
        assertEquals(0, git.waitFor(), "git ls-files");

        Set<String> found = new TreeSet<>();
        for (String file : files) {
            Path path = root.resolve(file);
            if (Files.isRegularFile(path) && PRIVATE_KEY.matcher(text(path)).find()) {
                found.add(file);
            }
        }
        assertEquals(new TreeSet<>(TEST_PRIVATE_KEYS), found);
    }

    /** Unlike the check above this one also sees ignored files: they would still end up in the image. */
    @Test
    void noPrivateKeyExistsUnderShippedResourcesTheUpdaterOrTheTools() throws IOException {
        List<Path> roots = List.of(module.resolve("src/main/resources"), module.resolve("../updater").normalize(),
                module.resolve("../../tools/update").normalize());
        List<String> offenders = new ArrayList<>();
        for (Path root : roots) {
            assertTrue(Files.isDirectory(root), "expected directory: " + root);
            try (Stream<Path> files = Files.walk(root)) {
                for (Path file : files.filter(Files::isRegularFile).toList()) {
                    if (text(file).contains("PRIVATE KEY")) {
                        offenders.add(module.relativize(file).toString());
                    }
                }
            }
        }
        assertTrue(offenders.isEmpty(), "a private key block is present in: " + offenders);
    }

    private static List<String> problems(Path directory) throws IOException, GeneralSecurityException {
        List<String> problems = new ArrayList<>();
        if (!Files.isDirectory(directory)) {
            return problems;
        }
        List<Path> files;
        try (Stream<Path> entries = Files.list(directory)) {
            files = entries.sorted().toList();
        }
        Set<String> seen = new TreeSet<>();
        for (Path file : files) {
            String name = file.getFileName().toString();
            if (!KEY_FILES.contains(name)) {
                problems.add(name + ": not a key file of a channel");
                continue;
            }
            Set<String> keys = new TreeSet<>();
            SigningKeyLoader.parsePem(Files.readAllBytes(file)).forEach(key -> keys.add(TestSigningKeys.token(key)));
            if (keys.size() != 2) {
                problems.add(name + ": " + keys.size() + " different keys");
            }
            if (keys.contains(TestSigningKeys.token(TestSigningKeys.publicKey()))
                    || keys.contains(TestSigningKeys.token(TestSigningKeys.publicKey2()))) {
                problems.add(name + ": a test key");
            }
            if (keys.stream().anyMatch(seen::contains)) {
                problems.add("a key is in both files");
            }
            seen.addAll(keys);
        }
        return problems;
    }

    private static void write(Path directory, String channel, PublicKey... keys) throws IOException {
        StringBuilder pem = new StringBuilder();
        for (PublicKey key : keys) {
            pem.append("-----BEGIN PUBLIC KEY-----\n").append(Base64.getEncoder().encodeToString(key.getEncoded()))
                    .append("\n-----END PUBLIC KEY-----\n");
        }
        Files.writeString(directory.resolve(channel + "-public-keys.pem"), pem);
    }

    private static PublicKey newKey() throws GeneralSecurityException {
        return KeyPairGenerator.getInstance("Ed25519").generateKeyPair().getPublic();
    }

    private static String text(Path file) throws IOException {
        return new String(Files.readAllBytes(file), StandardCharsets.ISO_8859_1);
    }
}
