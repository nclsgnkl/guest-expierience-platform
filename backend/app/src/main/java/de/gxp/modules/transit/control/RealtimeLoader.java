package de.gxp.modules.transit.control;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.stream.Collectors;
import java.util.zip.GZIPInputStream;

import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;

import com.google.protobuf.CodedInputStream;
import com.google.protobuf.ExtensionRegistryLite;
import com.google.protobuf.WireFormat;
import com.google.transit.realtime.GtfsRealtime.FeedEntity;
import com.google.transit.realtime.GtfsRealtime.FeedHeader;
import com.google.transit.realtime.GtfsRealtime.FeedMessage;
import com.google.transit.realtime.GtfsRealtime.TripDescriptor;
import com.google.transit.realtime.GtfsRealtime.TripUpdate;

import jakarta.annotation.PreDestroy;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;

/**
 * The realtime feed: fetched when someone views departures, at most once per
 * interval and shared by all viewers. Of the whole country's updates only those
 * for the trips at the stops are kept, in memory. Logs name neither the address
 * nor the answer.
 */
@ApplicationScoped
class RealtimeLoader {

    /**
     * @param interval between two fetches, at the least
     * @param patience how long a viewer waits for a running fetch
     * @param timeout  for the download
     * @param bytes    the largest feed taken, unpacked
     */
    record Limits(Duration interval, Duration patience, Duration timeout, long bytes) {

        static final Limits DEFAULT = new Limits(Duration.ofSeconds(120), Duration.ofSeconds(3),
                Duration.ofSeconds(30), 100L << 20);
    }

    /** @param builtAt as the feed's header says */
    private record Snapshot(Instant builtAt, Map<Departures.RunId, TripUpdate> updates) {
    }

    private static final Logger LOG = Logger.getLogger(RealtimeLoader.class);

    private static final String DEFAULT_URL = "https://realtime.gtfs.de/realtime-free.pb";
    private static final Duration MAX_AGE = Duration.ofMinutes(5);
    /** Departures planned this far around now are worth asking about; late ones are still to come. */
    private static final Duration DUE_SINCE = Duration.ofHours(1);
    private static final Duration DUE_WITHIN = Duration.ofHours(2);

    private final String url;
    private final String userAgent;
    private final Limits limits;
    private final HttpClient http;
    private final ExecutorService executor;
    private volatile Snapshot snapshot;
    private CompletableFuture<Void> fetching;
    private Instant startedAt;

    @Inject
    RealtimeLoader(@ConfigProperty(name = "gxp.transit.realtime-url") Optional<String> url,
            @ConfigProperty(name = "quarkus.application.version") String version) {
        this(url.map(String::strip).orElse(DEFAULT_URL), "gxp-backend/" + version, Limits.DEFAULT);
    }

    RealtimeLoader(String url, String userAgent, Limits limits) {
        this.url = url;
        this.userAgent = userAgent;
        this.limits = limits;
        this.http = HttpClient.newBuilder()
                .connectTimeout(limits.timeout())
                .followRedirects(HttpClient.Redirect.NORMAL)
                .build();
        ClassLoader loader = RealtimeLoader.class.getClassLoader();
        this.executor = Executors.newSingleThreadExecutor(task -> {
            Thread thread = new Thread(task, "transit-realtime");
            thread.setDaemon(true);
            thread.setContextClassLoader(loader);
            return thread;
        });
    }

    /** For tests: as if nothing had been fetched yet. */
    synchronized void forget() {
        startedAt = null;
        snapshot = null;
    }

    /** Another object whenever the source was heard anew; {@code null} before. */
    Object heard() {
        return snapshot;
    }

    @PreDestroy
    void close() {
        executor.shutdownNow();
        http.shutdownNow();
    }

    /**
     * What realtime says about the trips of the timetable; empty when there is
     * nothing current. Fetches first when that is due, and then waits a little.
     *
     * @param timetable {@code null} when there is none
     */
    Map<Departures.RunId, Departures.Run> runs(StopTimetable timetable, Instant now) {
        if (!Departures.leavesBetween(timetable, now, now.minus(DUE_SINCE), now.plus(DUE_WITHIN))) {
            return Map.of();
        }
        await(refresh(timetable, now));
        Snapshot held = snapshot;
        // a time from the future would never grow old
        if (held == null || Duration.between(held.builtAt(), now).abs().compareTo(MAX_AGE) > 0) {
            return Map.of();
        }
        return RealtimeRuns.of(timetable, held.updates());
    }

    private synchronized CompletableFuture<Void> refresh(StopTimetable timetable, Instant now) {
        boolean running = fetching != null && !fetching.isDone();
        // a start later than now means the clock went back
        boolean recent = startedAt != null && !now.isBefore(startedAt)
                && now.isBefore(startedAt.plus(limits.interval()));
        if (!running && !recent) {
            Set<String> tripIds = timetable.trips().stream().map(StopTimetable.Trip::id).collect(Collectors.toSet());
            startedAt = now;
            fetching = CompletableFuture.runAsync(() -> fetch(tripIds), executor);
        }
        return fetching;
    }

    private void await(CompletableFuture<Void> running) {
        try {
            running.get(limits.patience().toMillis(), TimeUnit.MILLISECONDS);
        } catch (TimeoutException e) {
            // a later answer has it
        } catch (ExecutionException e) {
            LOG.warnf("Realtime data not loaded: %s", e.getCause().getClass().getSimpleName());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    /** A failed fetch leaves the last answer, which ages out. */
    private void fetch(Set<String> tripIds) {
        try {
            snapshot = download(tripIds);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (FeedException e) {
            LOG.warnf("Realtime data not loaded: %s", e.getMessage());
        } catch (IOException | ExecutionException | TimeoutException | RuntimeException e) {
            // the class only: a message may quote the address or the answer
            Throwable cause = e instanceof ExecutionException && e.getCause() != null ? e.getCause() : e;
            LOG.warnf("Realtime data not loaded: %s", cause.getClass().getSimpleName());
        }
    }

    private Snapshot download(Set<String> tripIds)
            throws IOException, InterruptedException, ExecutionException, TimeoutException, FeedException {
        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .timeout(limits.timeout())
                .header("User-Agent", userAgent)
                .header("Accept-Encoding", "gzip")
                .build();
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        CompletableFuture<HttpResponse<Void>> pending = http.sendAsync(request,
                HttpResponse.BodyHandlers.ofByteArrayConsumer(chunk -> chunk.ifPresent(bytes -> {
                    if (body.size() + (long) bytes.length > limits.bytes()) {
                        throw new UncheckedIOException(new IOException("too large"));
                    }
                    body.writeBytes(bytes);
                })));
        HttpResponse<Void> response;
        try {
            // the request timeout ends with the headers; this one covers the body
            response = pending.get(limits.timeout().toMillis(), TimeUnit.MILLISECONDS);
        } finally {
            pending.cancel(true);
        }
        if (response.statusCode() != 200) {
            throw new FeedException("download-failed", "HTTP " + response.statusCode());
        }
        InputStream feed = new ByteArrayInputStream(body.toByteArray());
        if (response.headers().firstValue("Content-Encoding").filter("gzip"::equalsIgnoreCase).isPresent()) {
            feed = new GZIPInputStream(feed, 1 << 16);
        }
        return read(new Capped(feed, limits.bytes()), tripIds);
    }

    /**
     * Reads the message entity by entity: the whole of it as objects would not
     * fit a small box's memory.
     */
    private static Snapshot read(InputStream feed, Set<String> tripIds) throws IOException, FeedException {
        CodedInputStream input = CodedInputStream.newInstance(feed);
        ExtensionRegistryLite none = ExtensionRegistryLite.getEmptyRegistry();
        Instant builtAt = null;
        Map<Departures.RunId, TripUpdate> updates = new HashMap<>();
        for (int tag = input.readTag(); tag != 0; tag = input.readTag()) {
            int field = WireFormat.getTagFieldNumber(tag);
            if (field == FeedMessage.HEADER_FIELD_NUMBER) {
                FeedHeader header = input.readMessage(FeedHeader.parser(), none);
                builtAt = header.hasTimestamp() ? Instant.ofEpochSecond(header.getTimestamp()) : null;
            } else if (field == FeedMessage.ENTITY_FIELD_NUMBER) {
                FeedEntity entity = input.readMessage(FeedEntity.parser(), none);
                TripDescriptor trip = entity.getTripUpdate().getTrip();
                if (entity.hasTripUpdate() && !entity.getIsDeleted() && tripIds.contains(trip.getTripId())) {
                    LocalDate day = day(trip.getStartDate());
                    if (day != null) {
                        updates.put(new Departures.RunId(trip.getTripId(), day), entity.getTripUpdate());
                    }
                }
            } else if (!input.skipField(tag)) {
                break;
            }
        }
        if (builtAt == null) {
            throw new FeedException("feed-invalid", "no timestamp");
        }
        return new Snapshot(builtAt, updates);
    }

    private static LocalDate day(String date) {
        try {
            return LocalDate.parse(date, DateTimeFormatter.BASIC_ISO_DATE);
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    /** Fails once more than the limit was read. */
    private static final class Capped extends FilterInputStream {

        private long left;

        Capped(InputStream in, long limit) {
            super(in);
            this.left = limit;
        }

        @Override
        public int read() throws IOException {
            int read = super.read();
            if (read >= 0) {
                count(1);
            }
            return read;
        }

        @Override
        public int read(byte[] buffer, int offset, int length) throws IOException {
            int read = super.read(buffer, offset, length);
            if (read > 0) {
                count(read);
            }
            return read;
        }

        @Override
        public long skip(long bytes) throws IOException {
            long skipped = super.skip(bytes);
            count(skipped);
            return skipped;
        }

        private void count(long bytes) throws IOException {
            left -= bytes;
            if (left < 0) {
                throw new IOException("too large");
            }
        }
    }
}
