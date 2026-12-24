package de.gxp.modules.weather.control;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.UncheckedIOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import com.sun.net.httpserver.HttpHandler;
import com.sun.net.httpserver.HttpServer;

/** Stands in for the Deutscher Wetterdienst on a loopback port; no test asks the real one. */
final class FakeWeatherServer implements AutoCloseable {

    /** Address and headers of every request for the list of stations, as text. */
    final List<String> requests = new CopyOnWriteArrayList<>();
    /** The same for forecasts, of the latest run. */
    final List<String> forecastRequests = new CopyOnWriteArrayList<>();
    /** The same for the runs before it. */
    final List<String> earlierRequests = new CopyOnWriteArrayList<>();
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final HttpServer server;
    private volatile HttpHandler handler;
    private volatile HttpHandler forecastHandler;
    private volatile HttpHandler earlierHandler;

    FakeWeatherServer(int port) throws IOException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), port), 0);
        server.setExecutor(executor);
        server.createContext("/", exchange -> {
            requests.add(exchange.getRequestURI() + " " + exchange.getRequestHeaders().entrySet());
            handler.handle(exchange);
        });
        server.createContext("/forecast/", exchange -> {
            forecastRequests.add(exchange.getRequestURI() + " " + exchange.getRequestHeaders().entrySet());
            forecastHandler.handle(exchange);
        });
        server.createContext("/runs/", exchange -> {
            boolean latest = exchange.getRequestURI().getPath().endsWith("/LATEST.kmz");
            (latest ? forecastRequests : earlierRequests)
                    .add(exchange.getRequestURI() + " " + exchange.getRequestHeaders().entrySet());
            (latest ? forecastHandler : earlierHandler).handle(exchange);
        });
        serve(stations());
        failEarlier(404);
        failForecast(404);
        server.start();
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
        return "http://127.0.0.1:" + server.getAddress().getPort() + "/stations.cfg";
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
        return "http://127.0.0.1:" + server.getAddress().getPort() + "/forecast/{station}.kmz";
    }

    /** The address of a source that keeps its earlier runs. */
    String runsUrl() {
        return "http://127.0.0.1:" + server.getAddress().getPort() + "/runs/{station}/{run}.kmz";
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
        server.stop(0);
        executor.shutdownNow();
    }
}
