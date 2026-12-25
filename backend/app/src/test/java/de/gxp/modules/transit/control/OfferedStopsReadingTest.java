package de.gxp.modules.transit.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNotSame;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;

import java.io.IOException;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.List;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import de.gxp.api.model.TransitStopDto;
import de.gxp.modulespi.OfferedRoute;

/** When the timetable is read for the stops in the surroundings, and what is calculated anew. */
class OfferedStopsReadingTest {

    private static final Instant NOW = Instant.parse("2026-12-25T10:00:00Z");
    private static final List<TransitStopDto> STOPS = GtfsFixture.stops();
    private static final String KEY = TimetableStore.key(STOPS.getFirst());

    private String revision = "one";
    private StopTimetable timetable;
    private volatile boolean failing;
    private volatile int reads;
    private OfferedStops offered;

    @BeforeEach
    void read(@TempDir Path directory) throws IOException {
        timetable = GtfsFixture.read(GtfsFixture.feed().zip(directory), STOPS, NOW, GtfsZip.Limits.DEFAULT)
                .orElseThrow();
        offered = new OfferedStops(new TimetableStore(null, null) {
            @Override
            State state() {
                return new State(NOW, null, null, NOW, null, KEY, KEY, NOW, revision);
            }

            @Override
            synchronized StopTimetable timetable(State state, List<TransitStopDto> stops) {
                reads++;
                if (failing) {
                    throw new IllegalStateException();
                }
                return timetable;
            }

            @Override
            StopTimetable inMemory(State state, List<TransitStopDto> stops) {
                return timetable;
            }
        });
    }

    @AfterEach
    void close() {
        offered.close();
    }

    private List<String> lines(Instant now) {
        return offered.places(STOPS, now).getFirst().routes();
    }

    /** What is there once the timetable has been read that many times. */
    private List<String> linesAfter(int wanted, Instant now) throws InterruptedException {
        lines(now);
        Instant giveUp = Instant.now().plus(Duration.ofSeconds(10));
        while ((reads < wanted || offered.reading()) && Instant.now().isBefore(giveUp)) {
            Thread.sleep(5);
        }
        assertEquals(wanted, reads);
        List<String> lines = lines(now);
        assertEquals(wanted, reads, "read again at once");
        return lines;
    }

    private OfferedRoute route(Instant now) {
        return offered.route(STOPS, KEY, "1", now);
    }

    @Test
    void theLinesStayWhenTheSameTimetableCannotBeReadAgain() throws InterruptedException {
        assertEquals(List.of("1"), linesAfter(1, NOW));

        failing = true;
        assertEquals(List.of("1"), linesAfter(2, NOW.plus(Duration.ofHours(1))));
        assertNotNull(route(NOW.plus(Duration.ofHours(1))));

        // of another one they may be wrong
        revision = "two";
        assertNull(linesAfter(3, NOW.plus(Duration.ofHours(1))));
    }

    @Test
    void afterAnErrorItIsReadAgainAFewMinutesLater() throws InterruptedException {
        failing = true;
        assertNull(linesAfter(1, NOW));
        assertNull(linesAfter(1, NOW.plus(Duration.ofMinutes(4))));

        failing = false;
        assertEquals(List.of("1"), linesAfter(2, NOW.plus(Duration.ofMinutes(5))));
        assertEquals(List.of("1"), linesAfter(2, NOW.plus(Duration.ofMinutes(64))));
    }

    @Test
    void aRouteIsCalculatedOncePerDayAndTimetable() throws InterruptedException {
        linesAfter(1, NOW);
        OfferedRoute route = route(NOW);
        assertNotNull(route);
        assertSame(route, route(NOW.plus(Duration.ofMinutes(50))));

        // an hour before midnight, and after it: another day
        Instant evening = Instant.parse("2026-12-25T22:30:00Z");
        linesAfter(2, evening);
        assertSame(route, route(evening));
        assertNotSame(route, route(evening.plus(Duration.ofMinutes(40))));

        revision = "two";
        linesAfter(3, NOW);
        assertNotSame(route, route(NOW));
        assertNull(offered.route(STOPS, KEY, "2", NOW));
    }
}
