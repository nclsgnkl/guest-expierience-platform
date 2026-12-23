package de.gxp.modules.transit.control;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.function.Supplier;

import de.gxp.api.model.TransitLiveDto;

/**
 * The last computed departures: many guests ask, and within seconds nothing
 * changes. Whoever asks while they are computed waits for them.
 */
final class AnswerCache {

    static final Duration HOLDS = Duration.ofSeconds(5);

    private record Answer(StopTimetable timetable, Object heard, Instant computedAt, TransitLiveDto live) {
    }

    private Answer last;

    /**
     * @param timetable another object for every revision, {@code null} without one
     * @param heard     likewise for what realtime last said
     */
    synchronized TransitLiveDto answer(StopTimetable timetable, Object heard, Instant now,
            Supplier<TransitLiveDto> compute) {
        // a computation later than now means the clock went back
        if (last == null || last.timetable() != timetable || last.heard() != heard
                || now.isBefore(last.computedAt()) || !now.isBefore(last.computedAt().plus(HOLDS))) {
            last = new Answer(timetable, heard, now, compute.get());
            return last.live();
        }
        TransitLiveDto live = last.live();
        // the kiosk sets its clock by the server time: never that of the computation
        var serverTime = now.truncatedTo(ChronoUnit.MILLIS).atOffset(ZoneOffset.UTC);
        return new TransitLiveDto()
                .serverTime(serverTime)
                .asOf(live.getAsOf() == null ? null : serverTime)
                .timeZone(live.getTimeZone())
                .departures(live.getDepartures());
    }
}
