package de.gxp.modules.weather.control;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/** Fetches a small file of the source into memory. */
final class WeatherDownload implements AutoCloseable {

    private final HttpClient http;
    private final String userAgent;
    private final Duration timeout;
    private final int maxBytes;

    /** @param timeout for the whole download */
    WeatherDownload(String userAgent, Duration timeout, int maxBytes) {
        this.userAgent = userAgent;
        this.timeout = timeout;
        this.maxBytes = maxBytes;
        this.http = HttpClient.newBuilder()
                .connectTimeout(timeout)
                .followRedirects(HttpClient.Redirect.NORMAL)
                .build();
    }

    /** @param etag {@code null} without one */
    record Answer(int status, byte[] body, String etag) {
    }

    /** @throws IOException whatever went wrong; the message names neither the address nor the answer */
    byte[] fetch(String url) throws IOException, InterruptedException {
        Answer answer = fetch(url, null, new CompletableFuture<>());
        if (answer.status() != 200) {
            throw new IOException("HTTP " + answer.status());
        }
        return answer.body();
    }

    /**
     * The answer whatever its status.
     *
     * @param etag      of the file already there, {@code null} to get it in any case
     * @param abandoned ends the download at once when it completes, also when it already has
     * @throws CancellationException when abandoned
     * @throws IOException           when there is none; the message as above
     */
    Answer fetch(String url, String etag, CompletableFuture<Void> abandoned) throws IOException, InterruptedException {
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        HttpResponse<Void> response;
        try {
            HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(url))
                    .timeout(timeout)
                    .header("User-Agent", userAgent);
            if (etag != null) {
                request.header("If-None-Match", etag);
            }
            CompletableFuture<HttpResponse<Void>> pending = http.sendAsync(request.build(),
                    HttpResponse.BodyHandlers.ofByteArrayConsumer(chunk -> chunk.ifPresent(bytes -> {
                        if (body.size() + (long) bytes.length > maxBytes) {
                            throw new UncheckedIOException(new IOException("too large"));
                        }
                        body.writeBytes(bytes);
                    })));
            try {
                // the request timeout ends with the headers; this one covers the body
                CompletableFuture.anyOf(abandoned, pending).get(timeout.toMillis(), TimeUnit.MILLISECONDS);
                if (abandoned.isDone()) {
                    throw new CancellationException();
                }
                response = pending.join();
            } finally {
                pending.cancel(true);
            }
        } catch (ExecutionException e) {
            throw new IOException(e.getCause().getClass().getSimpleName());
        } catch (CancellationException e) {
            throw e;
        } catch (TimeoutException | RuntimeException e) {
            throw new IOException(e.getClass().getSimpleName());
        }
        return new Answer(response.statusCode(), body.toByteArray(),
                response.headers().firstValue("ETag").orElse(null));
    }

    @Override
    public void close() {
        http.shutdownNow();
    }
}
