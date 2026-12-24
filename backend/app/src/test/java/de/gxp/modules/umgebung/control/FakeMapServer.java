package de.gxp.modules.umgebung.control;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

/** Stands in for the source of the map on a loopback port; no test asks the real one. */
final class FakeMapServer implements AutoCloseable {

    /** Answers one request for a range of a build. */
    interface Ranges {
        void answer(HttpExchange exchange, byte[] file, int from, int to) throws IOException;
    }

    /** @param range {@code null} for a whole file */
    record Request(String path, String range) {
    }

    private static final Pattern RANGE = Pattern.compile("bytes=(\\d+)-(\\d+)");

    final List<Request> requests = new CopyOnWriteArrayList<>();
    private final Map<String, byte[]> files = new ConcurrentHashMap<>();
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final HttpServer server;
    private volatile CountDownLatch gate;
    private volatile String builds = "[]";
    private volatile Ranges ranges = FakeMapServer::answer;

    FakeMapServer() throws IOException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.setExecutor(executor);
        server.createContext("/", exchange -> {
            try (exchange) {
                handle(exchange);
            }
        });
        server.start();
    }

    private void handle(HttpExchange exchange) throws IOException {
        String path = exchange.getRequestURI().getPath();
        String range = exchange.getRequestHeaders().getFirst("Range");
        requests.add(new Request(path, range));
        CountDownLatch held = gate;
        if (held != null) {
            try {
                held.await(20, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
        byte[] file = files.get(path);
        Matcher bytes = RANGE.matcher(range == null ? "" : range);
        if (path.equals("/builds.json")) {
            exchange.sendResponseHeaders(200, 0);
            exchange.getResponseBody().write(builds.getBytes());
        } else if (file == null || !bytes.matches()) {
            exchange.sendResponseHeaders(404, -1);
        } else {
            ranges.answer(exchange, file, Integer.parseInt(bytes.group(1)),
                    Math.min(file.length, Integer.parseInt(bytes.group(2)) + 1));
        }
    }

    /** As it should be. */
    static void answer(HttpExchange exchange, byte[] file, int from, int to) throws IOException {
        answer(exchange, from + "-" + (to - 1) + "/" + file.length, "\"one\"", to - from);
        exchange.getResponseBody().write(file, from, to - from);
    }

    static void answer(HttpExchange exchange, String range, String etag, int length) throws IOException {
        exchange.getResponseHeaders().add("Content-Range", "bytes " + range);
        exchange.getResponseHeaders().add("ETag", etag);
        exchange.sendResponseHeaders(206, length);
    }

    /** Sends without an end; gives up when the other side does. */
    static void endless(HttpExchange exchange) throws IOException {
        exchange.sendResponseHeaders(200, 0);
        OutputStream out = exchange.getResponseBody();
        byte[] block = new byte[1 << 16];
        while (!Thread.currentThread().isInterrupted()) {
            out.write(block);
        }
    }

    String url() {
        return "http://127.0.0.1:" + server.getAddress().getPort() + "/";
    }

    void builds(String json) {
        builds = json;
    }

    void ranges(Ranges next) {
        ranges = next;
    }

    void file(String name, byte[] content) {
        files.put("/" + name, content);
    }

    List<String> rangesAsked() {
        return requests.stream().map(Request::range).filter(range -> range != null).toList();
    }

    /** Requests wait until {@link #release()}. */
    void hold() {
        gate = new CountDownLatch(1);
    }

    void release() {
        CountDownLatch held = gate;
        gate = null;
        if (held != null) {
            held.countDown();
        }
    }

    @Override
    public void close() {
        release();
        server.stop(0);
        executor.shutdownNow();
    }
}
