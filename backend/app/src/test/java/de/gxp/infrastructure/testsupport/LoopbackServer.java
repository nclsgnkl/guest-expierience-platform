package de.gxp.infrastructure.testsupport;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;
import com.sun.net.httpserver.HttpServer;

/**
 * The HTTP server of a fake source, on a loopback port. A port that the app's
 * configuration names comes from {@link #hold()}: it is bound before the app
 * starts and never given back, because whatever else asks for a port in
 * between (the database container, a connection) could get it.
 */
public final class LoopbackServer implements AutoCloseable {

    private static final Map<Integer, LoopbackServer> HELD = new ConcurrentHashMap<>();
    /** Hangs up without an answer, like a source that is away. */
    private static final HttpHandler AWAY = HttpExchange::close;

    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final HttpServer server;
    private volatile HttpHandler handler;

    private LoopbackServer(HttpHandler handler) throws IOException {
        this.handler = handler;
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.setExecutor(executor);
        server.createContext("/", exchange -> this.handler.handle(exchange));
        server.start();
    }

    /** Binds a port until the tests end; the source is away until {@link #open} gives it a handler. */
    public static int hold() {
        try {
            LoopbackServer held = new LoopbackServer(AWAY);
            HELD.put(held.port(), held);
            return held.port();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /** @param port one from {@link #hold()}, or 0 for a server of its own */
    public static LoopbackServer open(int port, HttpHandler handler) throws IOException {
        if (port == 0) {
            return new LoopbackServer(handler);
        }
        LoopbackServer held = HELD.get(port);
        if (held == null) {
            throw new IllegalArgumentException("port " + port + " is not held");
        }
        held.handler = handler;
        return held;
    }

    public int port() {
        return server.getAddress().getPort();
    }

    /** The source is away from now on; a held port stays bound. */
    @Override
    public void close() {
        if (HELD.containsKey(port())) {
            handler = AWAY;
            return;
        }
        server.stop(0);
        executor.shutdownNow();
    }
}
