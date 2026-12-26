package de.gxp.infrastructure.web;

import io.vertx.ext.web.Router;
import io.vertx.ext.web.RoutingContext;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;

/**
 * A browser that no longer needs an answer cancels the request, as with every tile of the
 * map that is moved out of sight. Over HTTP/2 the server fails then ("Request has already
 * been read", "Stream no longer exists"), and Quarkus logged each one as an error with its
 * stack trace. Nobody is there to be answered and nothing is broken.
 */
@ApplicationScoped
public class AbandonedRequests {

    void install(@Observes Router router) {
        // before the failure handler of Quarkus, which is the last one
        router.route().failureHandler(AbandonedRequests::drop);
    }

    private static void drop(RoutingContext context) {
        if (!context.response().closed()) {
            context.next();
        }
    }
}
