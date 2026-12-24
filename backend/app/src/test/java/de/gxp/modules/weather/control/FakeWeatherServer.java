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

    /** Address and headers of every request, as text. */
    final List<String> requests = new CopyOnWriteArrayList<>();
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final HttpServer server;
    private volatile HttpHandler handler;

    FakeWeatherServer(int port) throws IOException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), port), 0);
        server.setExecutor(executor);
        server.createContext("/", exchange -> {
            requests.add(exchange.getRequestURI() + " " + exchange.getRequestHeaders().entrySet());
            handler.handle(exchange);
        });
        serve(stations());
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
        handler = exchange -> {
            exchange.sendResponseHeaders(200, body.length);
            try (OutputStream out = exchange.getResponseBody()) {
                out.write(body);
            }
        };
    }

    void fail(int status) {
        handler = exchange -> {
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
