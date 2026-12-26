package de.gxp.modules.surroundings.control;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.EnumSet;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

import org.jboss.logging.Logger;

import de.gxp.infrastructure.http.ApiErrors;
import jakarta.annotation.PreDestroy;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;

/**
 * Decides when to load. It looks whenever something may have changed: the content
 * was stored, a run has ended, the box has started, a waiting time is over. What
 * it goes by is stored, so that a restart does not shorten the time after an error.
 */
@ApplicationScoped
class AreaUpdates {

    /**
     * What the stored content asks for.
     *
     * @param area      {@code null} without a position
     * @param automatic whether the box loads by itself
     * @param kept      see {@link AreaStore#replacePlaces}
     */
    record Wish(MapArea area, boolean automatic, Set<String> kept) {
    }

    /**
     * @param retry    after an error, then twice as long each time
     * @param maxRetry the longest of these
     * @param renew    how old loaded data get before a night renews them
     * @param ask      between two runs a manager asks for
     * @param earliest how long after the nightly call the renewal starts
     * @param latest   the longest this takes: the boxes shall not all come at once
     */
    record Waits(Duration retry, Duration maxRetry, Duration renew, Duration ask, Duration earliest,
            Duration latest) {

        /** Renewed after a week: half a day less, as no night starts at the time of the last. */
        static final Waits DEFAULT = new Waits(Duration.ofHours(1), Duration.ofDays(1),
                Duration.ofDays(7).minusHours(12), Duration.ofHours(1), Duration.ofMinutes(10),
                Duration.ofMinutes(120));
    }

    private static final Logger LOG = Logger.getLogger(AreaUpdates.class);

    private final AreaLoader loader;
    private final Clock clock;
    private final Waits waits;
    private final ScheduledExecutorService timer;
    private Future<?> next;
    /** The last run and its start; {@code null} before the first. */
    private AreaLoader.Order last;
    private Instant lastStart;

    @Inject
    AreaUpdates(AreaLoader loader) {
        this(loader, Clock.systemUTC(), Waits.DEFAULT);
    }

    AreaUpdates(AreaLoader loader, Clock clock, Waits waits) {
        this.loader = loader;
        this.clock = clock;
        this.waits = waits;
        ClassLoader classes = AreaUpdates.class.getClassLoader();
        this.timer = Executors.newSingleThreadScheduledExecutor(task -> {
            Thread thread = new Thread(task, "surroundings-updates");
            thread.setDaemon(true);
            thread.setContextClassLoader(classes);
            return thread;
        });
    }

    @PreDestroy
    void close() {
        timer.shutdownNow();
    }

    /** For tests: as if the box had just started. */
    synchronized void forget() {
        last = null;
        cancel();
    }

    /**
     * Starts loading what is missing and due, or waits until it is.
     *
     * @param content read again each time
     */
    void check(Supplier<Wish> content) {
        check(content, false);
    }

    /** Also renews what is old, at some time of this night. */
    void renewTonight(Supplier<Wish> content) {
        long wait = ThreadLocalRandom.current().nextLong(waits.earliest().toMillis(), waits.latest().toMillis() + 1);
        timer.schedule(() -> check(content, true), wait, TimeUnit.MILLISECONDS);
    }

    private synchronized void check(Supplier<Wish> content, boolean renew) {
        if (loader.loading()) {
            return; // the end of the run checks again
        }
        cancel();
        try {
            Wish wish = content.get();
            if (wish.area() == null || !wish.automatic()) {
                return;
            }
            Instant now = clock.instant();
            Instant soonest = null;
            Set<AreaPart> due = EnumSet.noneOf(AreaPart.class);
            for (AreaPart part : offered()) {
                Instant at = due(loader.state(part), wish.area(), now, renew);
                if (at != null && !at.isAfter(now)) {
                    due.add(part);
                } else if (at != null && (soonest == null || at.isBefore(soonest))) {
                    soonest = at;
                }
            }
            Instant again = afterUnstoredRun(wish.area(), due);
            if (again.isAfter(now)) {
                checkIn(Duration.between(now, again), content);
            } else if (!due.isEmpty()) {
                start(wish.area(), due, false, content);
            } else if (soonest != null) {
                checkIn(Duration.between(now, soonest), content);
            }
        } catch (RuntimeException e) {
            // the class only: a message may quote the content
            LOG.warnf("Not known what to load: %s", e.getClass().getSimpleName());
            checkIn(waits.retry(), content);
        }
    }

    /** {@code null}: nothing to do before something changes or, if old data do not count, a night comes. */
    private Instant due(AreaStore.State state, MapArea area, Instant now, boolean renew) {
        boolean tried = area.key().equals(state.tried());
        if (tried && state.status() == AreaStore.Status.FAILED) {
            return retryAt(state, now);
        }
        if (!area.key().equals(state.area())) {
            return now;
        }
        Instant checked = tried ? state.endedAt() : state.loadedAt();
        return renew && checked != null && !checked.plus(waits.renew()).isAfter(now) ? now : null;
    }

    /** When a part whose last run failed is tried again, provided the box loads by itself. */
    Instant retryAt(AreaStore.State state) {
        return retryAt(state, clock.instant());
    }

    private Instant retryAt(AreaStore.State state, Instant now) {
        Duration wait = waits.retry();
        for (int i = 1; i < state.attempts() && wait.compareTo(waits.maxRetry()) < 0; i++) {
            wait = wait.multipliedBy(2);
        }
        Instant failed = state.endedAt() == null ? state.startedAt() : state.endedAt();
        // a failure later than now means the clock went back
        return (failed.isAfter(now) ? now : failed).plus(wait.compareTo(waits.maxRetry()) < 0 ? wait : waits.maxRetry());
    }

    /**
     * A run that could not even store how it ended, on a full disk for one, looks
     * as if it had never been: without this it would start again at once.
     *
     * @return when it may, in the past without such a run
     */
    private Instant afterUnstoredRun(MapArea area, Set<AreaPart> due) {
        return last == null || due.isEmpty() || !last.area().equals(area) || !last.parts().containsAll(due)
                ? Instant.MIN : lastStart.plus(waits.retry());
    }

    private Set<AreaPart> offered() {
        Set<AreaPart> offered = EnumSet.allOf(AreaPart.class);
        offered.removeIf(part -> !loader.offers(part));
        return offered;
    }

    private boolean start(MapArea area, Set<AreaPart> parts, boolean asked, Supplier<Wish> content) {
        AreaLoader.Order order = new AreaLoader.Order(area, parts, asked, () -> content.get().kept());
        if (!loader.start(order, () -> check(content))) {
            return false;
        }
        last = order;
        lastStart = clock.instant();
        return true;
    }

    private void cancel() {
        if (next != null) {
            next.cancel(false);
            next = null;
        }
    }

    private void checkIn(Duration wait, Supplier<Wish> content) {
        if (!timer.isShutdown()) {
            next = timer.schedule(() -> check(content), Math.max(1, wait.toMillis()), TimeUnit.MILLISECONDS);
        }
    }

    /** A manager asks for a run. Answers {@code 409} or {@code 429} when there cannot be one now. */
    synchronized void ask(Supplier<Wish> content) {
        MapArea area = content.get().area();
        if (area == null) {
            throw ApiErrors.conflict("surroundings-position-missing", "No position is stored yet");
        }
        if (loader.loading()) {
            throw running();
        }
        Instant now = clock.instant();
        Instant asked = Arrays.stream(AreaPart.values()).map(part -> loader.state(part).askedAt())
                .filter(Objects::nonNull).max(Instant::compareTo).orElse(null);
        // asked later than now means the clock went back
        if (asked != null && !asked.isAfter(now) && asked.plus(waits.ask()).isAfter(now)) {
            throw ApiErrors.tooManyRequests("surroundings-update-too-soon", "The last update was asked for less than an"
                    + " hour ago", Duration.between(now, asked.plus(waits.ask())).toSeconds() + 1);
        }
        cancel();
        if (!start(area, offered(), true, content)) {
            throw running();
        }
    }

    private static RuntimeException running() {
        return ApiErrors.conflict("surroundings-update-running", "The map data are being loaded");
    }
}
