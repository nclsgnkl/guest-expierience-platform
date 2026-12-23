package de.gxp.modules.transit.control;

import java.time.Duration;
import java.time.Instant;
import java.util.function.Supplier;

/**
 * The last computed departures: many guests ask, and within seconds nothing
 * changes. Whoever asks while they are computed waits for them. One entry,
 * whatever guests filter by: filtering happens on what is held.
 */
final class AnswerCache<T> {

    static final Duration HOLDS = Duration.ofSeconds(5);

    private record Answer<T>(StopTimetable timetable, Object heard, Instant computedAt, T computed) {
    }

    private Answer<T> last;

    /**
     * @param timetable another object for every revision, {@code null} without one
     * @param heard     likewise for what realtime last said
     */
    synchronized T answer(StopTimetable timetable, Object heard, Instant now, Supplier<T> compute) {
        // a computation later than now means the clock went back
        if (last == null || last.timetable() != timetable || last.heard() != heard
                || now.isBefore(last.computedAt()) || !now.isBefore(last.computedAt().plus(HOLDS))) {
            last = new Answer<>(timetable, heard, now, compute.get());
        }
        return last.computed();
    }
}
