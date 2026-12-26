package de.gxp.modules.surroundings.control;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.List;

import org.junit.jupiter.api.Test;

class ByteRangeTest {

    private static ByteRange range(long offset, long length) {
        return new ByteRange(offset, length);
    }

    @Test
    void joinsWhatTouchesOrOverlaps() {
        assertEquals(List.of(range(0, 30), range(40, 5)),
                ByteRange.join(List.of(range(10, 10), range(40, 5), range(0, 10), range(15, 15), range(10, 10)), 0));
    }

    @Test
    void fillsTheSmallestGapsFirst() {
        List<ByteRange> ranges = List.of(range(0, 100), range(120, 100), range(225, 100), range(330, 100));

        assertEquals(List.of(range(0, 100), range(120, 310)), ByteRange.join(ranges, 0.05));
        assertEquals(List.of(range(0, 430)), ByteRange.join(ranges, 0.1));
    }

    @Test
    void neverReadsMoreThanTheSpareOfEqualGaps() {
        List<ByteRange> ranges = List.of(range(0, 100), range(110, 100), range(220, 100), range(330, 100));

        assertEquals(List.of(range(0, 320), range(330, 100)), ByteRange.join(ranges, 0.05));
    }

    @Test
    void nothingIsNothing() {
        assertEquals(List.of(), ByteRange.join(List.of(), 0.05));
    }
}
