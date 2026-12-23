package de.gxp.modules.transit.control;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.time.Instant;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.Test;

import de.gxp.api.model.TransitLiveDto;

class AnswerCacheTest {

    private static final Instant NOW = Instant.parse("2026-12-23T06:00:00Z");

    private final AnswerCache answers = new AnswerCache();
    private final AtomicInteger computed = new AtomicInteger();

    private void ask(Object heard, Instant now) {
        answers.answer(null, heard, now, () -> {
            computed.incrementAndGet();
            return new TransitLiveDto();
        });
    }

    @Test
    void computesAgainAfterAFewSecondsOrOnNewRealtimeData() {
        Object first = new Object();
        ask(first, NOW);
        ask(first, NOW.plus(AnswerCache.HOLDS).minusMillis(1));
        assertEquals(1, computed.get());

        ask(first, NOW.plus(AnswerCache.HOLDS));
        assertEquals(2, computed.get());

        ask(new Object(), NOW.plus(AnswerCache.HOLDS));
        assertEquals(3, computed.get());

        // the clock went back
        ask(new Object(), NOW);
        assertEquals(4, computed.get());
    }
}
