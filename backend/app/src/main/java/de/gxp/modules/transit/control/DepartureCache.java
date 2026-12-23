package de.gxp.modules.transit.control;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import de.gxp.api.model.TransitLiveDto;
import de.gxp.api.model.TransitStopDto;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;

/**
 * The departures every kiosk shares, held in memory per stop. They are fetched
 * only when somebody asks, by one caller at a time; the others get what is held.
 */
@ApplicationScoped
class DepartureCache {

    private static final Duration REFRESH_AFTER = Duration.ofSeconds(120);
    private static final Duration MAX_AGE = Duration.ofHours(12);
    private static final Duration PAST_TOLERANCE = Duration.ofSeconds(30);

    private final Map<String, Entry> entries = new ConcurrentHashMap<>();
    private final Clock clock;
    private final TransitousClient client;

    @Inject
    DepartureCache(TransitousClient client) {
        this(Clock.systemUTC(), client);
    }

    DepartureCache(Clock clock, TransitousClient client) {
        this.clock = clock;
        this.client = client;
    }

    /** May call the timetable service: never call this inside a transaction. */
    TransitLiveDto live(TransitStopDto stop) {
        Entry entry = entries.computeIfAbsent(stop.getId(), id -> new Entry());
        if (entry.claim(clock.instant())) {
            try {
                entry.hold(client.departures(stop), clock.instant());
            } catch (TransitUnavailableException e) {
                // what is held stays; the client has logged the reason
            } finally {
                entry.release();
            }
        }
        return entry.answer(clock.instant());
    }

    private static final class Entry {

        private Instant lastAttempt;
        private boolean fetching;
        private Instant asOf;
        private TransitousClient.Timetable held;

        synchronized boolean claim(Instant now) {
            // an attempt later than now means the clock went back: it must not hold up the next one
            if (fetching || (lastAttempt != null && !now.isBefore(lastAttempt)
                    && now.isBefore(lastAttempt.plus(REFRESH_AFTER)))) {
                return false;
            }
            fetching = true;
            lastAttempt = now;
            return true;
        }

        synchronized void hold(TransitousClient.Timetable fetched, Instant now) {
            held = fetched;
            asOf = now;
        }

        synchronized void release() {
            fetching = false;
        }

        synchronized TransitLiveDto answer(Instant now) {
            if (held != null && now.isAfter(asOf.plus(MAX_AGE))) {
                held = null;
            }
            TransitLiveDto live = new TransitLiveDto().serverTime(utc(now));
            if (held == null) {
                return live;
            }
            Instant gone = now.minus(PAST_TOLERANCE);
            return live
                    .asOf(utc(asOf))
                    .timeZone(held.timeZone())
                    .departures(new ArrayList<>(held.departures().stream()
                            .filter(departure -> !departure.getExpected().toInstant().isBefore(gone))
                            .toList()));
        }

        private static OffsetDateTime utc(Instant instant) {
            return instant.truncatedTo(ChronoUnit.MILLIS).atOffset(ZoneOffset.UTC);
        }
    }
}
