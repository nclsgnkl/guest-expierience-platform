package de.gxp.modules.surroundings.control;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.UncheckedIOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpResponse.BodySubscriber;
import java.net.http.HttpResponse.BodySubscribers;
import java.net.http.HttpResponse.ResponseInfo;
import java.nio.ByteBuffer;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Flow;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** The requests of one run, all within one time limit. */
final class AreaDownload implements AutoCloseable {

    private static final Duration HEADERS_TIMEOUT = Duration.ofMinutes(1);
    private static final Pattern CONTENT_RANGE = Pattern.compile("bytes (\\d{1,18})-(\\d{1,18})/(\\d{1,18})");

    private final HttpClient http;
    private final String userAgent;
    private final long deadline;

    /** @param timeout for all requests together, from now */
    AreaDownload(String userAgent, Duration timeout, HttpClient.Redirect redirects) {
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(30)).followRedirects(redirects).build();
        this.userAgent = userAgent;
        this.deadline = System.nanoTime() + timeout.toNanos();
    }

    /** A small file. */
    byte[] whole(String url, int maxBytes) throws LoadException, InterruptedException {
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        send(request(url), maxBytes, body, info -> info.statusCode() == 200 ? null : "HTTP " + info.statusCode());
        return body.toByteArray();
    }

    /** Where the address points to, without going there. */
    URI redirect(URI url) throws LoadException, InterruptedException {
        String[] location = new String[1];
        send(head(url), 0, OutputStream.nullOutputStream(), info -> {
            location[0] = info.headers().firstValue("Location").orElse(null);
            return info.statusCode() / 100 == 3 && location[0] != null ? null
                    : "no redirect but HTTP " + info.statusCode();
        });
        try {
            return url.resolve(location[0]);
        } catch (IllegalArgumentException e) {
            throw LoadException.invalid("unreadable redirect");
        }
    }

    /** The size of a file, not loaded yet. */
    long size(URI url) throws LoadException, InterruptedException {
        long[] size = new long[1];
        send(head(url), 0, OutputStream.nullOutputStream(), info -> {
            size[0] = info.headers().firstValueAsLong("Content-Length").orElse(-1);
            return info.statusCode() != 200 ? "HTTP " + info.statusCode() : size[0] < 0 ? "size unknown" : null;
        });
        return size[0];
    }

    /** A large file, which must have the size it was said to have. */
    void copy(URI url, long size, OutputStream out) throws LoadException, InterruptedException {
        long received = send(request(url.toString()), size, out,
                info -> info.statusCode() == 200 ? null : "HTTP " + info.statusCode());
        if (received != size) {
            throw new LoadException(LoadException.DOWNLOAD_FAILED, "answer cut off");
        }
    }

    private HttpRequest.Builder head(URI url) {
        return request(url.toString()).method("HEAD", HttpRequest.BodyPublishers.noBody());
    }

    Archive archive(String url) {
        return new Archive(url);
    }

    /** A file far too large to load, of which only ranges are read. It must stay the same between them. */
    final class Archive implements Pmtiles.Source {

        private final String url;
        /** Both unknown until the first answer. */
        private long size = -1;
        private String etag;

        private Archive(String url) {
            this.url = url;
        }

        @Override
        public long size() {
            return size;
        }

        @Override
        public byte[] read(ByteRange range) throws LoadException, InterruptedException {
            ByteArrayOutputStream body = new ByteArrayOutputStream(Math.toIntExact(range.length()));
            copy(range, body);
            return body.toByteArray();
        }

        /** Writes the range, or what the file has of it when it ends before. */
        void copy(ByteRange range, OutputStream out) throws LoadException, InterruptedException {
            HttpRequest.Builder request = request(url)
                    .header("Range", "bytes=" + range.offset() + "-" + (range.end() - 1));
            long received = send(request, range.length(), out, info -> refusal(range, info));
            if (received != Math.min(range.end(), size) - range.offset()) {
                throw new LoadException(LoadException.DOWNLOAD_FAILED, "answer cut off");
            }
        }

        private String refusal(ByteRange asked, ResponseInfo info) {
            if (info.statusCode() == 200) {
                return "answer without a range";
            }
            if (info.statusCode() != 206) {
                return "HTTP " + info.statusCode();
            }
            Matcher range = CONTENT_RANGE.matcher(info.headers().firstValue("Content-Range").orElse(""));
            if (!range.matches()) {
                return "answer without a range";
            }
            long total = Long.parseLong(range.group(3));
            String tag = info.headers().firstValue("ETag").orElse("");
            if (size < 0) {
                size = total;
                etag = tag;
            } else if (size != total || !etag.equals(tag)) {
                return "file changed";
            }
            return Long.parseLong(range.group(1)) == asked.offset()
                    && Long.parseLong(range.group(2)) == Math.min(asked.end(), total) - 1 ? null : "another range";
        }
    }

    private HttpRequest.Builder request(String url) {
        return HttpRequest.newBuilder(URI.create(url)).timeout(HEADERS_TIMEOUT).header("User-Agent", userAgent);
    }

    /**
     * @param refusal why not to take the body, {@code null} to take it
     * @return the bytes written
     */
    private long send(HttpRequest.Builder request, long maxBytes, OutputStream out,
            Function<ResponseInfo, String> refusal) throws LoadException, InterruptedException {
        // written by the client's threads, read when the answer has completed
        String[] refused = new String[1];
        long[] written = new long[1];
        CompletableFuture<HttpResponse<Void>> pending = http.sendAsync(request.build(), info -> {
            refused[0] = refusal.apply(info);
            return refused[0] != null ? new Discarded() : BodySubscribers.ofByteArrayConsumer(
                    chunk -> chunk.ifPresent(bytes -> {
                        written[0] += bytes.length;
                        if (written[0] > maxBytes) {
                            throw new UncheckedIOException(new IOException("too large"));
                        }
                        try {
                            out.write(bytes);
                        } catch (IOException e) {
                            throw new UncheckedIOException(e);
                        }
                    }));
        });
        try {
            // the request timeout ends with the headers; this one covers the body
            pending.get(Math.max(0, deadline - System.nanoTime()), TimeUnit.NANOSECONDS);
        } catch (ExecutionException | TimeoutException e) {
            Throwable cause = e instanceof ExecutionException ? e.getCause() : e;
            // the class only: a message may quote the address
            throw new LoadException(LoadException.DOWNLOAD_FAILED, cause.getClass().getSimpleName());
        } finally {
            pending.cancel(true);
        }
        if (refused[0] != null) {
            throw new LoadException(LoadException.DOWNLOAD_FAILED, refused[0]);
        }
        return written[0];
    }

    /** Ends the answer unread: it may be the whole file. */
    private static final class Discarded implements BodySubscriber<Void> {

        @Override
        public CompletionStage<Void> getBody() {
            return CompletableFuture.completedFuture(null);
        }

        @Override
        public void onSubscribe(Flow.Subscription subscription) {
            subscription.cancel();
        }

        @Override
        public void onNext(List<ByteBuffer> item) {
            // cancelled
        }

        @Override
        public void onError(Throwable throwable) {
            // cancelled
        }

        @Override
        public void onComplete() {
            // cancelled
        }
    }

    @Override
    public void close() {
        http.shutdownNow();
    }
}
