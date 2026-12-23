package de.gxp.infrastructure.http;

import jakarta.ws.rs.HttpMethod;
import jakarta.ws.rs.container.ContainerRequestContext;
import jakarta.ws.rs.container.ContainerRequestFilter;
import jakarta.ws.rs.ext.Provider;

/**
 * Refuses a large body on the guest API before it is parsed: guests only send a
 * few choices, while the server-wide limit has room for image uploads. The server
 * reads no more than the stated length, so a body without one is refused as well.
 */
@Provider
class GuestBodyLimit implements ContainerRequestFilter {

    static final int MAX_BYTES = 64 * 1024;

    @Override
    public void filter(ContainerRequestContext request) {
        if (!HttpMethod.PUT.equals(request.getMethod())
                || !request.getUriInfo().getPath().startsWith("/api/guest/")) {
            return;
        }
        int length = request.getLength();
        if (length < 0 || length > MAX_BYTES) {
            request.abortWith(ApiErrors.payloadTooLarge("body-too-large",
                    "The body must state its length and hold at most " + MAX_BYTES + " bytes").getResponse());
        }
    }
}
