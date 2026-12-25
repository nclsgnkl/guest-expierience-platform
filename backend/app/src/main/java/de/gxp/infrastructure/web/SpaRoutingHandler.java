package de.gxp.infrastructure.web;

import io.quarkus.vertx.http.runtime.RouteConstants;
import io.vertx.core.http.HttpHeaders;
import io.vertx.ext.web.Router;
import io.vertx.ext.web.RoutingContext;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;

/**
 * Reloading a deep link of a bundled app (a kiosk on {@code /einstellungen}, a
 * manager on {@code /manage/x}) serves that app's {@code index.html}: the guest app
 * lives at {@code /}, the manager app under {@code /manage/}.
 *
 * <p>Only a {@code GET} that accepts {@code text/html} and whose path has no dot is
 * rerouted, so a missing file stays a 404. {@code /api} and {@code /q} are never
 * claimed, and {@code /manage} never by the guest app.
 *
 * <p>An app that is not packaged gets no route: its reroute would find nothing and
 * loop. The routes run after every real handler (REST, static resources) and before
 * the final 404.
 *
 * <p>Caching of static resources is off in {@code application.properties}, because its
 * default would pin a stale app for a day; the rerouted answer says {@code no-cache}.
 */
@ApplicationScoped
public class SpaRoutingHandler {

    private static final String GUEST_INDEX = "/index.html";
    private static final String MANAGER_INDEX = "/manage/index.html";

    void install(@Observes Router router) {
        if (bundled(GUEST_INDEX)) {
            router.get()
                    .order(RouteConstants.ROUTE_ORDER_AFTER_DEFAULT)
                    .handler(SpaRoutingHandler::guest);
        }
        if (bundled(MANAGER_INDEX)) {
            router.get()
                    .order(RouteConstants.ROUTE_ORDER_AFTER_DEFAULT)
                    .handler(SpaRoutingHandler::manager);
        }
    }

    /** Package-visible for the unit test of the inert half. */
    boolean bundled(String index) {
        return getClass().getResource("/META-INF/resources" + index) != null;
    }

    private static void guest(RoutingContext context) {
        String path = context.normalizedPath();
        if (isUnder("/api", path) || isUnder("/q", path) || isUnder("/manage", path)) {
            context.next();
            return;
        }
        serve(GUEST_INDEX, context);
    }

    private static void manager(RoutingContext context) {
        String path = context.normalizedPath();
        if (path.equals("/manage")) {
            // the app's addresses are relative to /manage/
            context.redirect("/manage/");
            return;
        }
        if (!isUnder("/manage", path)) {
            context.next();
            return;
        }
        serve(MANAGER_INDEX, context);
    }

    static boolean isUnder(String prefix, String path) {
        return path.equals(prefix) || path.startsWith(prefix + "/");
    }

    private static void serve(String index, RoutingContext context) {
        String accept = context.request().getHeader(HttpHeaders.ACCEPT);
        if (context.normalizedPath().contains(".") || accept == null || !accept.contains("text/html")) {
            context.next();
            return;
        }
        // Headers-end on the RESPONSE object, not putHeader-now and not the
        // RoutingContext's list: the static handler serving the rerouted file
        // writes its own headers, and the context's handler list does not
        // survive a reroute - the response object does.
        context.response().headersEndHandler(
                v -> context.response().putHeader(HttpHeaders.CACHE_CONTROL, "no-cache"));
        context.reroute(index);
    }
}
