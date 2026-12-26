package de.gxp.infrastructure.web;

import java.io.IOException;
import java.nio.channels.ClosedChannelException;
import java.util.List;

import org.jboss.logging.Logger;

import io.netty.handler.codec.http2.Http2Exception;
import io.netty.handler.ssl.SslClosedEngineException;
import io.quarkus.security.AuthenticationException;
import io.quarkus.security.ForbiddenException;
import io.quarkus.security.UnauthorizedException;
import io.vertx.core.http.HttpClosedException;
import io.vertx.core.http.StreamResetException;
import io.vertx.ext.web.Router;
import io.vertx.ext.web.RoutingContext;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;

/**
 * A browser that no longer needs an answer cancels the request, as with every tile of the
 * map that is moved out of sight. The server fails then, and Quarkus logged each one as an
 * error with its stack trace, though nobody is there to be answered and nothing is broken.
 *
 * <p>The guest app also gives up when an answer takes too long. What went wrong meanwhile
 * may be why, so everything that is not a consequence of the cancelling itself is logged.
 */
@ApplicationScoped
public class AbandonedRequests {

    private static final Logger LOG = Logger.getLogger(AbandonedRequests.class);

    /** Of Vert.x, Netty, Quarkus and Hibernate, whose exceptions for it have no type of their own. */
    private static final List<String> CANCELLED = List.of(
            "Request has already been read",
            "Stream no longer exists",
            "Connection has been closed",
            "Connection reset",
            "Broken pipe",
            // Quarkus closes it with the request, also under a query that is still running
            "Session/EntityManager is closed");

    void install(@Observes Router router) {
        // before the failure handler of Quarkus, which is the last one
        router.route().failureHandler(AbandonedRequests::handle);
    }

    private static void handle(RoutingContext context) {
        if (!context.response().closed()) {
            context.next();
            return;
        }
        Throwable failure = context.failure();
        if (failure != null && !isRefusal(failure) && !isCancellation(failure)) {
            // not the whole address: what somebody searched for is nobody's business
            LOG.errorf(failure, "%s %s failed after its client had left", context.request().method(),
                    context.normalizedPath());
        }
    }

    /** Quarkus answers these without logging them. */
    private static boolean isRefusal(Throwable failure) {
        return failure instanceof UnauthorizedException || failure instanceof ForbiddenException
                || failure instanceof AuthenticationException;
    }

    static boolean isCancellation(Throwable failure) {
        Throwable cause = failure;
        while (cause instanceof IOException && cause.getCause() != null) {
            cause = cause.getCause();
        }
        String message = cause.getMessage();
        return cause instanceof ClosedChannelException || cause instanceof HttpClosedException
                || cause instanceof StreamResetException || cause instanceof SslClosedEngineException
                || cause instanceof Http2Exception.StreamException
                || message != null && CANCELLED.stream().anyMatch(message::startsWith);
    }
}
