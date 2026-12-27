package de.gxp.factoryreset.control;

import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import io.quarkus.runtime.Quarkus;
import io.quarkus.vertx.http.runtime.CurrentVertxRequest;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;

/** Ends the process. Docker starts it again ({@code restart: unless-stopped} in compose.yaml). */
@ApplicationScoped
class Restart {

    private static final long LONGEST_ANSWER_SECONDS = 5;

    @Inject
    CurrentVertxRequest currentRequest;

    volatile boolean pending;

    /** Whether this process is about to end. */
    boolean pending() {
        return pending;
    }

    /** Once the current request is answered, or its client is gone. */
    void afterResponse() {
        pending = true;
        CompletableFuture<Void> answered = new CompletableFuture<>();
        answered.completeOnTimeout(null, LONGEST_ANSWER_SECONDS, TimeUnit.SECONDS).thenRunAsync(this::exit);
        currentRequest.getCurrent().addEndHandler(result -> answered.complete(null));
    }

    // replaced in tests
    void exit() {
        Quarkus.asyncExit();
    }
}
