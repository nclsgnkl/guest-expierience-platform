package de.gxp.update.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.security.PublicKey;
import java.util.List;

import org.junit.jupiter.api.Test;

import de.gxp.update.TestSigningKeys;

/**
 * Without the key file updates are off; a file without a usable key refuses the
 * start. Asserted directly on the observer method: a {@code @QuarkusTest} that
 * expects its own boot to fail cannot report the failure as a green assertion
 * under Dev Services.
 */
class SigningKeyLoaderTest {

    @Test
    void loadsTheTwoTestKeysFromOneResourceInOrder() {
        SigningKeyLoader loader = new SigningKeyLoader(TestSigningKeys.PUBLIC_SET_RESOURCE);
        loader.onStart(null);
        List<PublicKey> keys = loader.keys();
        assertEquals(2, keys.size());
        assertEquals("EdDSA", keys.get(0).getAlgorithm());
        assertTrue(SigningKeyLoader.same(TestSigningKeys.publicKey(), keys.get(0)));
        assertTrue(SigningKeyLoader.same(TestSigningKeys.publicKey2(), keys.get(1)));
        assertFalse(SigningKeyLoader.same(keys.get(0), keys.get(1)));
    }

    @Test
    void aSingleKeyResourceIsASetOfOne() {
        SigningKeyLoader loader = new SigningKeyLoader(TestSigningKeys.PUBLIC_RESOURCE);
        assertEquals(1, loader.keys().size());
    }

    @Test
    void tokensAreReadAndGarbageIsRefused() {
        String one = TestSigningKeys.token(TestSigningKeys.publicKey());
        String tokens = one + "," + TestSigningKeys.token(TestSigningKeys.publicKey2());
        List<PublicKey> keys = SigningKeyLoader.parseTokens(tokens);
        assertEquals(2, keys.size());
        assertTrue(SigningKeyLoader.same(TestSigningKeys.publicKey2(), keys.get(1)));
        assertThrows(IllegalArgumentException.class, () -> SigningKeyLoader.parseTokens(""));
        assertThrows(IllegalArgumentException.class, () -> SigningKeyLoader.parseTokens(tokens + "," + tokens), "duplicates");
        assertThrows(IllegalArgumentException.class, () -> SigningKeyLoader.parseTokens(one + "," + one), "duplicated key");
        // shape-valid base64 that is not an Ed25519 SubjectPublicKeyInfo
        assertThrows(IllegalArgumentException.class, () -> SigningKeyLoader.parseTokens("A".repeat(59) + "="));
    }

    @Test
    void aMissingResourceIsAnEmptySetAndDoesNotStopTheStart() {
        SigningKeyLoader loader = new SigningKeyLoader("update/does-not-exist.pem");
        loader.onStart(null);
        assertTrue(loader.keys().isEmpty());
    }

    @Test
    void aResourceThatIsNotAPublicKeyRefusesStartup() {
        // the PRIVATE test key is a PEM file, but not a PUBLIC KEY block — refused, and its bytes never echoed
        SigningKeyLoader loader = new SigningKeyLoader(TestSigningKeys.PRIVATE_RESOURCE);
        IllegalStateException e = assertThrows(IllegalStateException.class, () -> loader.onStart(null));
        assertTrue(e.getMessage().endsWith(TestSigningKeys.PRIVATE_RESOURCE));
        assertFalse(e.getMessage().contains("M"), "no base64 material in the message");
    }
}
