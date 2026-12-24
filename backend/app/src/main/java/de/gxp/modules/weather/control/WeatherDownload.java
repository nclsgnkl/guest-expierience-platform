package de.gxp.modules.weather.control;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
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

    /** @throws IOException whatever went wrong; the message names neither the address nor the answer */
    byte[] fetch(String url) throws IOException, InterruptedException {
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        HttpResponse<Void> response;
        try {
            HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                    .timeout(timeout)
                    .header("User-Agent", userAgent)
                    .build();
            CompletableFuture<HttpResponse<Void>> pending = http.sendAsync(request,
                    HttpResponse.BodyHandlers.ofByteArrayConsumer(chunk -> chunk.ifPresent(bytes -> {
                        if (body.size() + (long) bytes.length > maxBytes) {
                            throw new UncheckedIOException(new IOException("too large"));
                        }
                        body.writeBytes(bytes);
                    })));
            try {
                // the request timeout ends with the headers; this one covers the body
                response = pending.get(timeout.toMillis(), TimeUnit.MILLISECONDS);
            } finally {
                pending.cancel(true);
            }
        } catch (ExecutionException e) {
            throw new IOException(e.getCause().getClass().getSimpleName());
        } catch (TimeoutException | RuntimeException e) {
            throw new IOException(e.getClass().getSimpleName());
        }
        if (response.statusCode() != 200) {
            throw new IOException("HTTP " + response.statusCode());
        }
        return body.toByteArray();
    }

    @Override
    public void close() {
        http.shutdownNow();
    }
}
