package de.gxp.infrastructure.web;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.net.URI;
import java.nio.channels.ClosedChannelException;
import java.util.ArrayList;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.LogSweep;
import io.netty.handler.codec.http2.Http2Error;
import io.netty.handler.codec.http2.Http2Exception;
import io.netty.handler.ssl.SslClosedEngineException;
import io.quarkus.test.common.http.TestHTTPResource;
import io.quarkus.test.junit.QuarkusTest;
import io.vertx.core.Vertx;
import io.vertx.core.http.HttpClientOptions;
import io.vertx.core.http.HttpClientRequest;
import io.vertx.core.http.HttpMethod;
import io.vertx.core.http.HttpVersion;
import io.vertx.core.http.StreamResetException;
import io.vertx.ext.web.Router;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

/** What the browser does over HTTP/2 when it no longer needs an answer. */
@QuarkusTest
class AbandonedRequestsTest {

    /** Vert.x closes a connection that cancels more than 200 within 30 seconds. */
    private static final int BURSTS = 15;

    /** HTTP/2's CANCEL. */
    private static final long CANCEL = 8;

    @Inject
    Vertx vertx;

    @Inject
    Router router;

    @Inject
    EntityManager entityManager;

    @TestHTTPResource("/api/guest/content")
    URI address;

    private final LogSweep log = new LogSweep();

    @BeforeEach
    void listen() {
        log.start();
    }

    @AfterEach
    void stopListening() {
        log.stop();
    }

    /** As they came when files, images and uploads were cancelled in the packaged app. */
    @Test
    void theKnownConsequencesOfCancellingAreToldFromErrors() {
        assertTrue(AbandonedRequests.isCancellation(Http2Exception.streamError(3, Http2Error.STREAM_CLOSED,
                "Stream closed before write could take place")));
        assertTrue(AbandonedRequests.isCancellation(new SslClosedEngineException("SSLEngine closed already")));
        assertTrue(AbandonedRequests.isCancellation(new IOException(new IOException(new StreamResetException(8)))));
        assertTrue(AbandonedRequests.isCancellation(new IOException(new ClosedChannelException())));
        assertTrue(AbandonedRequests.isCancellation(
                new IOException(new IOException("Failed to write", new IOException("Connection has been closed")))));

        assertFalse(AbandonedRequests.isCancellation(new IOException("No space left on device")));
        assertFalse(AbandonedRequests.isCancellation(new NullPointerException()));
        // another server hung up on the box
        assertFalse(AbandonedRequests.isCancellation(new IllegalStateException(new ClosedChannelException())));
    }

    @Test
    void whatWentWrongMeanwhileIsLoggedWithoutWhatWasAskedFor() throws Exception {
        // as when the database gives no connection
        var route = router.get("/slow-failure").order(Integer.MIN_VALUE).handler(context -> vertx.setTimer(200,
                timer -> context.fail(new IllegalStateException("No connection left"))));
        var client = vertx.createHttpClient();
        try {
            var request = client.request(HttpMethod.GET, address.getPort(), address.getHost(), "/slow-failure?q=secret")
                    .toCompletionStage().toCompletableFuture().get(5, TimeUnit.SECONDS);
            request.putHeader("Authorization", "Bearer secret").end();
            Thread.sleep(50);
            request.connection().close();
            Thread.sleep(500);
        } finally {
            client.close();
            route.remove();
        }

        var records = log.records();
        assertEquals(1, records.size(), log.describe());
        assertEquals("GET /slow-failure failed after its client had left", records.getFirst().getMessage());
        assertEquals("No connection left", records.getFirst().getThrown().getMessage());
    }

    @Test
    void cancellingARequestIsNoError() throws Exception {
        String token = DeviceFixtures.seedDevice(entityManager, 1L, "Abandoned");
        var client = vertx.createHttpClient(new HttpClientOptions()
                .setProtocolVersion(HttpVersion.HTTP_2)
                .setHttp2ClearTextUpgrade(false));
        try {
            for (int burst = 0; burst < BURSTS; burst++) {
                var requests = new ArrayList<HttpClientRequest>();
                for (int i = 0; i < 10; i++) {
                    var request = client.request(HttpMethod.GET, address.getPort(), address.getHost(), address.getPath())
                            .toCompletionStage().toCompletableFuture().get(5, TimeUnit.SECONDS);
                    request.putHeader("Authorization", "Bearer " + token).end();
                    requests.add(request);
                }
                // the server is still looking up the token of most of them
                Thread.sleep(burst % 3);
                requests.forEach(request -> request.reset(CANCEL));
                Thread.sleep(20);
            }
            Thread.sleep(500);
        } finally {
            client.close();
            DeviceFixtures.deleteDevice(entityManager, token);
        }

        assertEquals("", log.describe());
    }
}
