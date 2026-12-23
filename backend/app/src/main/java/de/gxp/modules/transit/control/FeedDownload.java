package de.gxp.modules.transit.control;

import java.io.IOException;
import java.io.OutputStream;
import java.io.UncheckedIOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;

/** Fetches the feed archive into a file, conditionally when the last answer is named. */
final class FeedDownload implements AutoCloseable {

    /**
     * @param bytes     the largest archive taken
     * @param freeBytes disk space that must be free before asking
     * @param timeout   for the whole download
     */
    record Limits(long bytes, long freeBytes, Duration timeout) {

        static final Limits DEFAULT = new Limits(600L << 20, 1L << 30, Duration.ofMinutes(30));
    }

    /** @param unchanged the source has nothing newer; nothing was written */
    record Answer(boolean unchanged, String etag, String lastModified) {
    }

    private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(30);
    private static final Duration HEADERS_TIMEOUT = Duration.ofMinutes(1);

    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(CONNECT_TIMEOUT)
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();
    private final String userAgent;
    private final Limits limits;

    FeedDownload(String userAgent, Limits limits) {
        this.userAgent = userAgent;
        this.limits = limits;
    }

    Answer fetch(String url, Path target, String etag, String lastModified)
            throws FeedException, InterruptedException {
        AtomicBoolean tooLarge = new AtomicBoolean();
        try {
            if (Files.getFileStore(target).getUsableSpace() < limits.freeBytes()) {
                throw new FeedException("insufficient-space", "not enough free disk space");
            }
            HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(url))
                    .timeout(HEADERS_TIMEOUT)
                    .header("User-Agent", userAgent);
            if (etag != null) {
                request.header("If-None-Match", etag);
            }
            if (lastModified != null) {
                request.header("If-Modified-Since", lastModified);
            }
            try (OutputStream out = Files.newOutputStream(target)) {
                long[] written = new long[1];
                CompletableFuture<HttpResponse<Void>> pending = http.sendAsync(request.build(),
                        HttpResponse.BodyHandlers.ofByteArrayConsumer(chunk -> chunk.ifPresent(bytes -> {
                            written[0] += bytes.length;
                            if (written[0] > limits.bytes()) {
                                tooLarge.set(true);
                                throw new UncheckedIOException(new IOException("too large"));
                            }
                            try {
                                out.write(bytes);
                            } catch (IOException e) {
                                throw new UncheckedIOException(e);
                            }
                        })));
                HttpResponse<Void> response;
                try {
                    // the request timeout ends with the headers; this one covers the body
                    response = pending.get(limits.timeout().toMillis(), TimeUnit.MILLISECONDS);
                } finally {
                    pending.cancel(true);
                }
                if (response.statusCode() == 304 && (etag != null || lastModified != null)) {
                    return new Answer(true, etag, lastModified);
                }
                if (response.statusCode() != 200) {
                    throw new FeedException("download-failed", "HTTP " + response.statusCode());
                }
                return new Answer(false, response.headers().firstValue("ETag").orElse(null),
                        response.headers().firstValue("Last-Modified").orElse(null));
            }
        } catch (ExecutionException | TimeoutException | IOException | RuntimeException e) {
            if (tooLarge.get()) {
                throw new FeedException("feed-too-large", "the archive passes the size limit");
            }
            // the class only: a message may quote the address
            throw new FeedException("download-failed", e.getClass().getSimpleName());
        }
    }

    @Override
    public void close() {
        http.shutdownNow();
    }
}
