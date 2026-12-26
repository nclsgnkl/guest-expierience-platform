package de.gxp.infrastructure.web;

import io.quarkus.vertx.http.runtime.filters.Filters;
import io.vertx.ext.web.RoutingContext;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;

/**
 * Lets the browser run and load only what the box itself serves, and only the box itself
 * frame the guest app. For {@code /q} it only forbids framing: Swagger UI needs inline
 * scripts.
 *
 * <p>Inline styles stay allowed because Angular adds component styles as
 * {@code <style>} elements. For the same reason both apps are built without inlined
 * critical CSS, which would need an inline script.
 */
@ApplicationScoped
public class ContentSecurityPolicy {

    static final String HEADER = "Content-Security-Policy";

    private static final String COMMON = "default-src 'none'; script-src 'self'; "
            + "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; "
            + "connect-src 'self'; base-uri 'self'; form-action 'none'; ";

    /** The map's worker starts from a blob. */
    static final String GUEST = COMMON + "worker-src blob:; frame-ancestors 'self'";

    /** It frames the guest app for the preview. */
    static final String MANAGER = COMMON + "frame-src 'self'; frame-ancestors 'none'";

    static final String API_DOCS = "frame-ancestors 'none'";

    /** Before every other filter and route, so that errors carry it too. */
    private static final int FIRST = 1000;

    void install(@Observes Filters filters) {
        filters.register(ContentSecurityPolicy::apply, FIRST);
    }

    private static void apply(RoutingContext context) {
        context.response().putHeader(HEADER, policyOf(context.normalizedPath()));
        context.next();
    }

    private static String policyOf(String path) {
        if (SpaRoutingHandler.isUnder("/q", path)) {
            return API_DOCS;
        }
        return SpaRoutingHandler.isUnder("/manage", path) ? MANAGER : GUEST;
    }
}
