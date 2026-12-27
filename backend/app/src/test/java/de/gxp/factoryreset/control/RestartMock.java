package de.gxp.factoryreset.control;

import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

import io.quarkus.test.Mock;
import io.vertx.core.http.HttpServerResponse;
import jakarta.enterprise.context.ApplicationScoped;

/** Notes the end of the process instead of ending the tests. */
@Mock
@ApplicationScoped
class RestartMock extends Restart {

    /** For each exit, whether the answer had been sent. */
    private final List<Boolean> exits = new CopyOnWriteArrayList<>();
    private volatile HttpServerResponse response;

    @Override
    void afterResponse() {
        response = currentRequest.getCurrent().response();
        super.afterResponse();
    }

    @Override
    void exit() {
        exits.add(response.ended());
    }

    List<Boolean> exits() {
        return exits;
    }

    void forget() {
        pending = false;
        exits.clear();
    }
}
