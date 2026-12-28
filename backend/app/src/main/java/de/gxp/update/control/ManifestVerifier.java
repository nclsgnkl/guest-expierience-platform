package de.gxp.update.control;

import java.security.GeneralSecurityException;
import java.security.PublicKey;
import java.security.Signature;
import java.util.List;

import jakarta.enterprise.context.ApplicationScoped;

/**
 * Detached Ed25519 verification over the EXACT manifest bytes: the signature
 * is accepted when ANY key of the trust set verifies it. No canonicalisation,
 * no parsing before this: the bytes fetched are the bytes verified. Throws
 * nothing outward.
 */
@ApplicationScoped
class ManifestVerifier {

    /** A raw Ed25519 signature is exactly this long; anything else is rejected before the JCA call. */
    static final int SIGNATURE_LENGTH = 64;

    /** Whether any key of {@code trusted} verifies the signature. */
    boolean verify(byte[] manifest, byte[] signature, List<PublicKey> trusted) {
        if (manifest == null || signature == null || signature.length != SIGNATURE_LENGTH || trusted == null) {
            return false;
        }
        for (PublicKey key : trusted) {
            try {
                Signature verifier = Signature.getInstance("Ed25519");
                verifier.initVerify(key);
                verifier.update(manifest);
                if (verifier.verify(signature)) {
                    return true;
                }
            } catch (GeneralSecurityException | IllegalStateException e) {
                // this key does not verify — try the next one; the outcome is "no key verified"
            }
        }
        return false;
    }
}
