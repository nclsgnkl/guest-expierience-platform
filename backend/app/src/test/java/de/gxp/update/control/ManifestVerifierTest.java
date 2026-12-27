package de.gxp.update.control;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PublicKey;
import java.util.Arrays;
import java.util.List;

import org.junit.jupiter.api.Test;

import de.gxp.update.TestSigningKeys;

/** Detached Ed25519 over exact bytes against a trust SET, JDK only. */
class ManifestVerifierTest {

    private static final byte[] MANIFEST = "{\n  \"schemaVersion\": 1,\n  \"channel\": \"stable\"\n}\n"
            .getBytes(StandardCharsets.UTF_8);

    private final ManifestVerifier verifier = new ManifestVerifier();
    private final List<PublicKey> set = new SigningKeyLoader(TestSigningKeys.PUBLIC_SET_RESOURCE).keys();

    @Test
    void eitherKeyOfTheSetVerifies() {
        assertTrue(verifier.verify(MANIFEST, TestSigningKeys.sign(MANIFEST), set), "key 1 (active)");
        assertTrue(verifier.verify(MANIFEST, TestSigningKeys.sign(MANIFEST, TestSigningKeys.privateKey2()), set), "key 2 (dormant)");
    }

    @Test
    void aKeyOutsideTheSetIsRefusedEvenIfItWasTrustedBefore() {
        List<PublicKey> rotated = List.of(TestSigningKeys.publicKey2());
        assertFalse(verifier.verify(MANIFEST, TestSigningKeys.sign(MANIFEST), rotated), "key 1 retired");
        assertFalse(verifier.verify(MANIFEST, TestSigningKeys.sign(MANIFEST), List.of()), "empty set trusts nothing");
    }

    @Test
    void oneFlippedByteAnywhereFails() {
        byte[] signature = TestSigningKeys.sign(MANIFEST);
        for (int i = 0; i < MANIFEST.length; i++) {
            byte[] tampered = MANIFEST.clone();
            tampered[i] ^= 0x01;
            assertFalse(verifier.verify(tampered, signature, set), "byte " + i + " (whitespace included)");
        }
        byte[] tamperedSignature = signature.clone();
        tamperedSignature[10] ^= 0x01;
        assertFalse(verifier.verify(MANIFEST, tamperedSignature, set));
    }

    @Test
    void aSignatureByAnotherKeyFails() throws Exception {
        KeyPair other = KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        assertFalse(verifier.verify(MANIFEST, TestSigningKeys.sign(MANIFEST, other.getPrivate()), set));
    }

    @Test
    void aSignatureOfTheWrongLengthOrNullFailsWithoutThrowing() {
        byte[] signature = TestSigningKeys.sign(MANIFEST);
        assertFalse(verifier.verify(MANIFEST, Arrays.copyOf(signature, 63), set));
        assertFalse(verifier.verify(MANIFEST, Arrays.copyOf(signature, 65), set));
        assertFalse(verifier.verify(MANIFEST, new byte[0], set));
        assertFalse(verifier.verify(MANIFEST, null, set));
        assertFalse(verifier.verify(null, signature, set));
        assertFalse(verifier.verify(MANIFEST, signature, null));
    }
}
