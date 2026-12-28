package de.gxp.modules.weather.control;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.UncheckedIOException;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import de.gxp.infrastructure.testsupport.LoopbackServer;

/** Stands in for the Deutscher Wetterdienst on a loopback port; no test asks the real one. */
final class FakeWeatherServer implements AutoCloseable {

    /** Address and headers of every request for the list of stations, as text. */
    final List<String> requests = new CopyOnWriteArrayList<>();
    /** The same for forecasts, of the latest run. */
    final List<String> forecastRequests = new CopyOnWriteArrayList<>();
    /** The same for the runs before it. */
    final List<String> earlierRequests = new CopyOnWriteArrayList<>();
    private final LoopbackServer server;
    private volatile HttpHandler handler;
    private volatile HttpHandler forecastHandler;
    private volatile HttpHandler earlierHandler;

    FakeWeatherServer(int port) throws IOException {
        serve(stations());
        failEarlier(404);
        failForecast(404);
        server = LoopbackServer.open(port, this::answer);
    }

    private void answer(HttpExchange exchange) throws IOException {
        String path = exchange.getRequestURI().getPath();
        String request = exchange.getRequestURI() + " " + exchange.getRequestHeaders().entrySet();
        if (path.startsWith("/forecast/") || path.startsWith("/runs/") && path.endsWith("/LATEST.kmz")) {
            forecastRequests.add(request);
            forecastHandler.handle(exchange);
        } else if (path.startsWith("/runs/")) {
            earlierRequests.add(request);
            earlierHandler.handle(exchange);
        } else {
            requests.add(request);
            handler.handle(exchange);
        }
    }

    /** Rows of the real list. */
    static byte[] stations() {
        try (InputStream rows = FakeWeatherServer.class.getResourceAsStream("/weather/stations.cfg")) {
            return rows.readAllBytes();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    String url() {
        return "http://127.0.0.1:" + server.port() + "/stations.cfg";
    }

    void handle(HttpHandler next) {
        handler = next;
    }

    void serve(byte[] body) {
        handler = answer(body);
    }

    void fail(int status) {
        handler = status(status);
    }

    String forecastUrl() {
        return "http://127.0.0.1:" + server.port() + "/forecast/{station}.kmz";
    }

    /** The address of a source that keeps its earlier runs. */
    String runsUrl() {
        return "http://127.0.0.1:" + server.port() + "/runs/{station}/{run}.kmz";
    }

    void handleEarlier(HttpHandler next) {
        earlierHandler = next;
    }

    void serveEarlier(byte[] body) {
        earlierHandler = answer(body);
    }

    void failEarlier(int status) {
        earlierHandler = status(status);
    }

    void handleForecast(HttpHandler next) {
        forecastHandler = next;
    }

    /** Answers 304 to whoever has this one. */
    void serveForecast(byte[] body, String etag) {
        forecastHandler = exchange -> {
            if (etag.equals(exchange.getRequestHeaders().getFirst("If-None-Match"))) {
                status(304).handle(exchange);
                return;
            }
            exchange.getResponseHeaders().add("ETag", etag);
            answer(body).handle(exchange);
        };
    }

    void failForecast(int status) {
        forecastHandler = status(status);
    }

    private static HttpHandler answer(byte[] body) {
        return exchange -> {
            exchange.sendResponseHeaders(200, body.length);
            try (OutputStream out = exchange.getResponseBody()) {
                out.write(body);
            }
        };
    }

    private static HttpHandler status(int status) {
        return exchange -> {
            exchange.sendResponseHeaders(status, -1);
            exchange.close();
        };
    }

    @Override
    public void close() {
        server.close();
    }
}
