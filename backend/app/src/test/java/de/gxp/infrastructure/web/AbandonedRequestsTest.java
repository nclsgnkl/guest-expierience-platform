package de.gxp.infrastructure.web;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.net.URI;
import java.util.ArrayList;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import de.gxp.infrastructure.testsupport.DeviceFixtures;
import de.gxp.infrastructure.testsupport.LogSweep;
import io.quarkus.test.common.http.TestHTTPResource;
import io.quarkus.test.junit.QuarkusTest;
import io.vertx.core.Vertx;
import io.vertx.core.http.HttpClientOptions;
import io.vertx.core.http.HttpClientRequest;
import io.vertx.core.http.HttpMethod;
import io.vertx.core.http.HttpVersion;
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
