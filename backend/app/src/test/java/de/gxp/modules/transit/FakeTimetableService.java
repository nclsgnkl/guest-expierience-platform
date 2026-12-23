package de.gxp.modules.transit;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Executors;
import java.util.zip.GZIPOutputStream;

import com.sun.net.httpserver.HttpHandler;
import com.sun.net.httpserver.HttpServer;

/** Stands in for the timetable service on a loopback port; no test calls the real one. */
public final class FakeTimetableService implements AutoCloseable {

    public record Request(String path, Map<String, String> parameters, String userAgent, String acceptEncoding) {
    }

    public static final String STOP_HIT = """
            {"type": "STOP", "id": "de-DELFI_de:09375:20005:0:1", "name": "Pentling Ortsmitte",
             "lat": 48.983227, "lon": 12.058329, "modes": ["BUS"],
             "areas": [{"name": "Deutschland", "adminLevel": 2},
                       {"name": "Landkreis Regensburg", "adminLevel": 6},
                       {"name": "Pentling", "adminLevel": 8}]}""";

    public static final String PLACE_HIT = """
            {"type": "PLACE", "id": "p1", "name": "Pentling", "lat": 48.99, "lon": 12.05}""";

    public final List<Request> requests = new CopyOnWriteArrayList<>();
    private final HttpServer server;
    private volatile HttpHandler handler = exchange -> {
        exchange.sendResponseHeaders(500, -1);
        exchange.close();
    };

    public FakeTimetableService(int port) throws IOException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), port), 0);
        server.setExecutor(Executors.newCachedThreadPool());
        server.createContext("/", exchange -> {
            Map<String, String> parameters = new HashMap<>();
            String query = exchange.getRequestURI().getRawQuery();
            if (query != null) {
                for (String pair : query.split("&")) {
                    String[] parts = pair.split("=", 2);
                    parameters.put(parts[0], URLDecoder.decode(parts[1], StandardCharsets.UTF_8));
                }
            }
            requests.add(new Request(exchange.getRequestURI().getPath(), parameters,
                    exchange.getRequestHeaders().getFirst("User-Agent"),
                    exchange.getRequestHeaders().getFirst("Accept-Encoding")));
            handler.handle(exchange);
        });
        server.start();
    }

    public String baseUrl() {
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    public void handle(HttpHandler next) {
        handler = next;
    }

    public void answer(int status, String body, Map<String, String> headers) {
        handler = exchange -> {
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            headers.forEach(exchange.getResponseHeaders()::add);
            if ("gzip".equals(headers.get("Content-Encoding"))) {
                ByteArrayOutputStream compressed = new ByteArrayOutputStream();
                try (OutputStream out = new GZIPOutputStream(compressed)) {
                    out.write(bytes);
                }
                bytes = compressed.toByteArray();
            }
            exchange.sendResponseHeaders(status, bytes.length == 0 ? -1 : bytes.length);
            try (OutputStream out = exchange.getResponseBody()) {
                out.write(bytes);
            }
        };
    }

    public void answer(String body) {
        answer(200, body, Map.of());
    }

    /** Geocoding answers the place or the stop by type; everything else is the timetable. */
    public void answerSearchAndDepartures(String stopTimes) {
        handle(exchange -> {
            String query = String.valueOf(exchange.getRequestURI().getRawQuery());
            String body = !exchange.getRequestURI().getPath().endsWith("/geocode") ? stopTimes
                    : "[" + (query.contains("type=PLACE") ? PLACE_HIT : STOP_HIT) + "]";
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, bytes.length);
            try (OutputStream out = exchange.getResponseBody()) {
                out.write(bytes);
            }
        });
    }

    @Override
    public void close() {
        server.stop(0);
    }
}
