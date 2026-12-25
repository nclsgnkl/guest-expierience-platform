package de.gxp.infrastructure.web;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

import io.vertx.core.Vertx;
import io.vertx.ext.web.Router;

/**
 * An app that is not packaged gets no route, so that its reroute cannot loop. Without
 * Quarkus: the test classpath carries both apps as fixtures, so their absence is
 * simulated.
 */
class SpaRoutingHandlerInertTest {

    @Test
    void withoutABundleNoRouteIsRegistered() {
        Vertx vertx = Vertx.vertx();
        try {
            Router router = Router.router(vertx);
            SpaRoutingHandler handler = new SpaRoutingHandler() {
                @Override
                boolean bundled(String index) {
                    return false;
                }
            };

            handler.install(router);

            assertTrue(router.getRoutes().isEmpty(), "no bundle -> the handler must stay inert");
        } finally {
            vertx.close();
        }
    }

    @Test
    void eachBundledAppGetsItsRoute() {
        Vertx vertx = Vertx.vertx();
        try {
            Router router = Router.router(vertx);
            new SpaRoutingHandler().install(router); // fixture on the test classpath

            assertEquals(2, router.getRoutes().size());
        } finally {
            vertx.close();
        }
    }
}
