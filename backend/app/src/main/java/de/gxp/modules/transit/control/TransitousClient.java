package de.gxp.modules.transit.control;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.zip.GZIPInputStream;

import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import de.gxp.api.model.TransitCallDto;
import de.gxp.api.model.TransitDepartureDto;
import de.gxp.api.model.TransitStopDto;
import jakarta.annotation.PreDestroy;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;

/**
 * The one way out to the timetable service (the MOTIS API, by default
 * Transitous). Sends nothing without a configured contact and stays quiet for
 * as long as a {@code 429} asks. Failures are logged without the URL.
 */
@ApplicationScoped
class TransitousClient {

    record Position(double lat, double lon) {
    }

    record Timetable(String timeZone, List<TransitDepartureDto> departures) {
    }

    private static final Logger LOG = Logger.getLogger(TransitousClient.class);

    private static final String DEFAULT_BASE_URL = "https://api.transitous.org";
    private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(3);
    private static final Duration REQUEST_TIMEOUT = Duration.ofSeconds(5);
    private static final Duration DEFAULT_PAUSE = Duration.ofMinutes(10);
    private static final long MAX_PAUSE_SECONDS = Duration.ofDays(1).toSeconds();
    private static final int MAX_BODY_BYTES = 2 * 1024 * 1024;
    private static final int MAX_ID_LENGTH = 256;
    private static final int MAX_NAME_LENGTH = 200;
    private static final int MAX_MODES = 20;
    private static final int MAX_MODE_LENGTH = 40;

    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(CONNECT_TIMEOUT)
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();
    private final Clock clock;
    private final ObjectMapper mapper;
    private final String baseUrl;
    private final String contact;
    private final String userAgent;
    private volatile Instant pausedUntil = Instant.MIN;

    /** Optional, so that an empty environment variable means unset. */
    @Inject
    TransitousClient(ObjectMapper mapper,
            @ConfigProperty(name = "gxp.transit.base-url") Optional<String> baseUrl,
            @ConfigProperty(name = "gxp.transit.contact") Optional<String> contact,
            @ConfigProperty(name = "quarkus.application.version") String version) {
        this(Clock.systemUTC(), mapper, baseUrl.orElse(DEFAULT_BASE_URL), contact.orElse(""), version);
    }

    TransitousClient(Clock clock, ObjectMapper mapper, String baseUrl, String contact, String version) {
        this.clock = clock;
        this.mapper = mapper;
        this.baseUrl = baseUrl.strip().replaceAll("/+$", "");
        this.contact = contact.strip();
        this.userAgent = "gxp-backend/" + version + " (" + this.contact + ")";
    }

    @PreDestroy
    void close() {
        http.shutdownNow();
    }

    boolean hasContact() {
        return !contact.isEmpty();
    }

    /** Where a place name lies; empty when the service knows none. */
    Optional<Position> position(String placeName) throws TransitUnavailableException {
        for (JsonNode hit : geocode("text=" + encode(placeName) + "&type=PLACE")) {
            if (hit.path("lat").isNumber() && hit.path("lon").isNumber()) {
                return Optional.of(new Position(hit.path("lat").asDouble(), hit.path("lon").asDouble()));
            }
        }
        return Optional.empty();
    }

    /** At most 10 stops by name, best first, each within the bounds of a storable stop. */
    List<TransitStopDto> stops(String query, Optional<Position> near) throws TransitUnavailableException {
        String bias = near.map(p -> "&place=" + encode(p.lat() + "," + p.lon()) + "&placeBias=10").orElse("");
        List<TransitStopDto> stops = new ArrayList<>();
        for (JsonNode hit : geocode("text=" + encode(query) + "&type=STOP" + bias)) {
            String id = text(hit, "id");
            String name = text(hit, "name");
            if (id == null || id.length() > MAX_ID_LENGTH || name == null
                    || !hit.path("lat").isNumber() || !hit.path("lon").isNumber()) {
                continue;
            }
            TransitStopDto stop = new TransitStopDto()
                    .id(id)
                    .name(clip(name))
                    .lat(hit.path("lat").asDouble())
                    .lon(hit.path("lon").asDouble())
                    .area(area(hit));
            for (JsonNode mode : hit.path("modes")) {
                if (stop.getModes().size() < MAX_MODES && mode.asText().length() <= MAX_MODE_LENGTH) {
                    stop.getModes().add(mode.asText());
                }
            }
            stops.add(stop);
        }
        return stops;
    }

    /** The next departures, ordered by expected time. */
    Timetable departures(TransitStopDto stop) throws TransitUnavailableException {
        // center stands in when a feed update changed the stop's id
        JsonNode body = get("/api/v6/stoptimes?stopId=" + encode(stop.getId())
                + "&center=" + encode(stop.getLat() + "," + stop.getLon())
                + "&radius=50&n=30&fetchStops=true&withAlerts=false");
        JsonNode stopTimes = body.path("stopTimes");
        if (!stopTimes.isArray()) {
            throw failure("unexpected answer");
        }
        Map<String, TransitDepartureDto> departures = new LinkedHashMap<>();
        String timeZone = text(body.path("place"), "tz");
        int unreadable = 0;
        for (JsonNode entry : stopTimes) {
            boolean cancelled = entry.path("cancelled").asBoolean() || entry.path("tripCancelled").asBoolean();
            // a cancellation closes boarding too, and it has to stay visible
            if (!cancelled && "NOT_ALLOWED".equals(entry.path("pickupDropoffType").asText())) {
                continue;
            }
            JsonNode place = entry.path("place");
            OffsetDateTime scheduled = time(place, "scheduledDeparture", "departure");
            if (scheduled == null) {
                unreadable++;
                continue;
            }
            OffsetDateTime expected = time(place, "departure", "scheduledDeparture");
            TransitDepartureDto departure = departure(entry, scheduled, expected, cancelled);
            departures.putIfAbsent(departure.getId(), departure);
            String zone = text(place, "tz");
            timeZone = zone != null ? zone : timeZone;
        }
        if (departures.isEmpty() && unreadable > 0) {
            throw failure("no readable departure");
        }
        List<TransitDepartureDto> ordered = new ArrayList<>(departures.values());
        ordered.sort(Comparator.comparing(departure -> departure.getExpected().toInstant()));
        return new Timetable(timeZone, List.copyOf(ordered));
    }

    private static TransitDepartureDto departure(JsonNode entry, OffsetDateTime scheduled, OffsetDateTime expected,
            boolean cancelled) {
        JsonNode place = entry.path("place");
        String line = first(text(entry, "displayName"), text(entry, "routeShortName"));
        String destination = first(text(entry, "headsign"), text(entry.path("tripTo"), "name"));
        String trip = first(text(entry, "tripId"), line + "|" + destination);
        TransitDepartureDto departure = new TransitDepartureDto()
                .id(trip + "|" + scheduled.toInstant())
                .line(line)
                .mode(first(text(entry, "mode"), "OTHER"))
                .destination(destination)
                .scheduled(scheduled)
                .expected(expected)
                .cancelled(cancelled)
                .platform(first(text(place, "track"), text(place, "scheduledTrack"), null));
        for (JsonNode next : entry.path("nextStops")) {
            String name = text(next, "name");
            OffsetDateTime time = time(next, "arrival", "scheduledArrival");
            if (name != null && time != null) {
                departure.getStops().add(new TransitCallDto().name(name).time(time));
            }
        }
        return departure;
    }

    private JsonNode geocode(String parameters) throws TransitUnavailableException {
        JsonNode body = get("/api/v1/geocode?" + parameters + "&numResults=10&language=de");
        if (!body.isArray()) {
            throw failure("unexpected answer");
        }
        return body;
    }

    private JsonNode get(String pathAndQuery) throws TransitUnavailableException {
        if (!hasContact()) {
            throw new TransitUnavailableException("no contact configured");
        }
        if (clock.instant().isBefore(pausedUntil)) {
            throw new TransitUnavailableException("paused after HTTP 429");
        }
        try {
            HttpRequest request = HttpRequest.newBuilder(URI.create(baseUrl + pathAndQuery))
                    .timeout(REQUEST_TIMEOUT)
                    .header("Accept", "application/json")
                    .header("Accept-Encoding", "gzip")
                    .header("User-Agent", userAgent)
                    .build();
            ByteArrayOutputStream body = new ByteArrayOutputStream();
            CompletableFuture<HttpResponse<Void>> pending = http.sendAsync(request,
                    HttpResponse.BodyHandlers.ofByteArrayConsumer(
                            chunk -> chunk.ifPresent(bytes -> append(body, bytes))));
            HttpResponse<Void> response;
            try {
                // the request timeout ends with the headers; this one covers the body
                response = pending.get(REQUEST_TIMEOUT.toMillis(), TimeUnit.MILLISECONDS);
            } finally {
                pending.cancel(true);
            }
            if (response.statusCode() == 429) {
                pause(response);
            }
            if (response.statusCode() != 200) {
                throw failure("HTTP " + response.statusCode());
            }
            boolean gzip = response.headers().firstValue("Content-Encoding")
                    .filter("gzip"::equalsIgnoreCase).isPresent();
            return mapper.readTree(gzip ? decompress(body.toByteArray()) : body.toByteArray());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw failure("interrupted");
        } catch (ExecutionException | TimeoutException | IOException | RuntimeException e) {
            // the class only: a message may quote the URL or the answer
            throw failure(e.getClass().getSimpleName());
        }
    }

    private void pause(HttpResponse<?> response) {
        long seconds = response.headers().firstValue("Retry-After")
                .filter(value -> value.matches("\\d{1,9}"))
                .map(value -> Math.min(Long.parseLong(value), MAX_PAUSE_SECONDS))
                .orElse(DEFAULT_PAUSE.toSeconds());
        pausedUntil = clock.instant().plusSeconds(seconds);
    }

    private static void append(ByteArrayOutputStream body, byte[] bytes) {
        if (body.size() + bytes.length > MAX_BODY_BYTES) {
            throw new UncheckedIOException(new IOException("answer too large"));
        }
        body.writeBytes(bytes);
    }

    private static byte[] decompress(byte[] compressed) throws IOException {
        try (InputStream in = new GZIPInputStream(new ByteArrayInputStream(compressed))) {
            byte[] bytes = in.readNBytes(MAX_BODY_BYTES + 1);
            if (bytes.length > MAX_BODY_BYTES) {
                throw new IOException("answer too large");
            }
            return bytes;
        }
    }

    private static TransitUnavailableException failure(String reason) {
        LOG.warnf("Timetable request failed: %s", reason);
        return new TransitUnavailableException(reason);
    }

    /** Municipality and district (OSM admin levels 8 and 6). */
    private static String area(JsonNode hit) {
        List<String> names = new ArrayList<>();
        for (int level : new int[] { 8, 6 }) {
            for (JsonNode area : hit.path("areas")) {
                String name = text(area, "name");
                if (area.path("adminLevel").asInt() == level && name != null && !names.contains(name)) {
                    names.add(name);
                    break;
                }
            }
        }
        return names.isEmpty() ? null : clip(String.join(", ", names));
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
    }

    private static String clip(String value) {
        return value.length() <= MAX_NAME_LENGTH ? value : value.substring(0, MAX_NAME_LENGTH);
    }

    /** {@code null} unless the field is a non-blank string. */
    private static String text(JsonNode node, String field) {
        JsonNode value = node.path(field);
        return value.isTextual() && !value.asText().isBlank() ? value.asText() : null;
    }

    private static String first(String value, String fallback) {
        return first(value, fallback, "");
    }

    private static String first(String value, String fallback, String otherwise) {
        if (value != null) {
            return value;
        }
        return fallback != null ? fallback : otherwise;
    }

    /** The first of the two fields that holds a timestamp, or {@code null}. */
    private static OffsetDateTime time(JsonNode node, String field, String fallback) {
        for (String name : new String[] { field, fallback }) {
            String value = text(node, name);
            if (value != null) {
                try {
                    return OffsetDateTime.parse(value);
                } catch (DateTimeParseException e) {
                    // the other field may still do
                }
            }
        }
        return null;
    }
}
