package de.gxp.auth.control;

import de.gxp.infrastructure.http.ApiErrors;
import io.quarkus.security.identity.SecurityIdentity;
import jakarta.ws.rs.HttpMethod;
import jakarta.ws.rs.container.ContainerRequestContext;
import jakarta.ws.rs.container.ContainerRequestFilter;
import jakarta.ws.rs.ext.Provider;

/**
 * Keeps a preview token to reading the guest API, also where anybody may go: the roles on
 * the Boundaries do not reach what is open to all, such as pairing.
 */
@Provider
class PreviewReadsOnly implements ContainerRequestFilter {

    private final SecurityIdentity identity;

    PreviewReadsOnly(SecurityIdentity identity) {
        this.identity = identity;
    }

    @Override
    public void filter(ContainerRequestContext request) {
        if (identity.hasRole(AuthControl.ROLE_PREVIEW)
                && !(HttpMethod.GET.equals(request.getMethod())
                        && request.getUriInfo().getPath().startsWith("/api/guest/"))) {
            request.abortWith(ApiErrors.forbidden("preview-reads-only",
                    "A preview may only read the guest screen").getResponse());
        }
    }
}
