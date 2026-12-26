package de.gxp.auth.control;

import java.security.Principal;

import de.gxp.device.control.DeviceControl;
import de.gxp.user.control.UserControl;
import io.quarkus.security.AuthenticationFailedException;
import io.quarkus.security.identity.AuthenticationRequestContext;
import io.quarkus.security.identity.IdentityProvider;
import io.quarkus.security.identity.SecurityIdentity;
import io.quarkus.security.identity.request.TokenAuthenticationRequest;
import io.quarkus.security.runtime.QuarkusSecurityIdentity;
import io.smallrye.mutiny.Uni;
import jakarta.enterprise.context.ApplicationScoped;

/**
 * Infrastructure adapter: ONE bearer authentication path, three token kinds
 * (REQ-410 — "one authentication path to review, not two"). A presented
 * token is resolved first against the in-memory manager {@link TokenStore}
 * (a hit slides the idle expiry, role {@code admin}), then against its
 * previews (role {@code preview}, valid only as long as the manager's session,
 * which it does not slide), then against
 * the device table by hash via {@link DeviceControl#verifyToken} (role
 * {@code device}). Preview and device identities carry their room, the ONLY
 * source a guest request's room is ever derived from. A miss on all —
 * unknown, idled-out or revoked — fails authentication into the mechanism's
 * existing 401 + Bearer challenge (REQ-412).
 *
 * <p>Every kind costs one indexed query per request — deliberate: instant
 * revocation beats caching a credential check, and a password reset by the
 * command on the box only reaches this process through the database. It runs via
 * {@code context.runBlocking(...)} because authentication may start on the
 * event loop and the lookup is blocking JDBC.
 *
 * <p>Manager identities carry the USERNAME as principal name (auth-hardening
 * REQ-612 — the audit trail attributes by it and "own" operations resolve
 * the account from it), role {@code admin}, the token hash (logout) and the
 * refreshed expiry ({@code GXP-Token-Expires}); device identities carry deviceId/roomId and
 * deliberately NO expiry attribute — device tokens do not slide, and the
 * expiry response filter skips them by that absence. No token material is
 * logged and failures carry no message (constitution principle 3).
 */
@ApplicationScoped
class TokenIdentityProvider implements IdentityProvider<TokenAuthenticationRequest> {

    static final String ROLE_ADMIN = "admin";
    static final String ATTRIBUTE_TOKEN_HASH = "gxp.token.hash";
    static final String ATTRIBUTE_TOKEN_EXPIRY = "gxp.token.expiry";

    private final TokenStore tokenStore;
    private final UserControl userControl;
    private final DeviceControl deviceControl;

    TokenIdentityProvider(TokenStore tokenStore, UserControl userControl, DeviceControl deviceControl) {
        this.tokenStore = tokenStore;
        this.userControl = userControl;
        this.deviceControl = deviceControl;
    }

    @Override
    public Class<TokenAuthenticationRequest> getRequestType() {
        return TokenAuthenticationRequest.class;
    }

    @Override
    public Uni<SecurityIdentity> authenticate(TokenAuthenticationRequest request, AuthenticationRequestContext context) {
        String tokenHash = TokenStore.sha256Hex(request.getToken().getToken());
        TokenStore.Session session = tokenStore.slide(tokenHash);
        if (session != null) {
            return context.runBlocking(() -> manager(tokenHash, session));
        }
        TokenStore.Preview preview = tokenStore.preview(tokenHash);
        if (preview != null) {
            return context.runBlocking(() -> preview(preview));
        }
        return context.runBlocking(() -> {
            DeviceControl.DeviceIdentity device = deviceControl.verifyToken(tokenHash);
            if (device == null) {
                throw new AuthenticationFailedException();
            }
            return QuarkusSecurityIdentity.builder()
                    .setPrincipal((Principal) () -> AuthControl.ROLE_DEVICE)
                    .addRole(AuthControl.ROLE_DEVICE)
                    .addAttribute(AuthControl.DEVICE_ID_ATTRIBUTE, device.deviceId())
                    .addAttribute(AuthControl.ROOM_ATTRIBUTE, device.roomId())
                    .build();
        });
    }

    private SecurityIdentity preview(TokenStore.Preview preview) {
        TokenStore.Session session = tokenStore.peek(preview.sessionHash());
        if (session == null || !userControl.isCurrent(session.username(), session.credential())) {
            throw new AuthenticationFailedException();
        }
        return QuarkusSecurityIdentity.builder()
                .setPrincipal((Principal) () -> AuthControl.ROLE_PREVIEW)
                .addRole(AuthControl.ROLE_PREVIEW)
                .addAttribute(AuthControl.ROOM_ATTRIBUTE, preview.roomId())
                .addAttribute(AuthControl.EXAMPLE_GUEST_ATTRIBUTE, preview.exampleGuest())
                .build();
    }

    private SecurityIdentity manager(String tokenHash, TokenStore.Session session) {
        if (!userControl.isCurrent(session.username(), session.credential())) {
            tokenStore.remove(tokenHash);
            throw new AuthenticationFailedException();
        }
        return QuarkusSecurityIdentity.builder()
                .setPrincipal((Principal) session::username)
                .addRole(ROLE_ADMIN)
                .addAttribute(ATTRIBUTE_TOKEN_HASH, tokenHash)
                .addAttribute(ATTRIBUTE_TOKEN_EXPIRY, session.expiry())
                .build();
    }
}
