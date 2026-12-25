package de.gxp.infrastructure.web;

import io.quarkus.vertx.http.runtime.filters.Filters;
import io.vertx.ext.web.RoutingContext;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;

/**
 * Lets the browser run and load only what the box itself serves. Applies to every
 * answer except {@code /q}: Swagger UI needs inline scripts.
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

    static final String MANAGER = COMMON + "frame-ancestors 'none'";

    /** Before every other filter and route, so that errors carry it too. */
    private static final int FIRST = 1000;

    void install(@Observes Filters filters) {
        filters.register(ContentSecurityPolicy::apply, FIRST);
    }

    private static void apply(RoutingContext context) {
        String path = context.normalizedPath();
        if (!SpaRoutingHandler.isUnder("/q", path)) {
            context.response().putHeader(HEADER,
                    SpaRoutingHandler.isUnder("/manage", path) ? MANAGER : GUEST);
        }
        context.next();
    }
}
