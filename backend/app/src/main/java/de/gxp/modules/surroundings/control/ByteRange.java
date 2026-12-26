package de.gxp.modules.surroundings.control;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.stream.IntStream;

/** Bytes of a file. */
record ByteRange(long offset, long length) {

    long end() {
        return offset + length;
    }

    /**
     * Joins the ranges into fewer to ask for. The smallest gaps are filled first,
     * as long as they add no more than {@code spare} of what is wanted.
     *
     * @return in order, none touching another; each of the ranges lies in one of them
     */
    static List<ByteRange> join(Collection<ByteRange> ranges, double spare) {
        List<ByteRange> apart = new ArrayList<>();
        ranges.stream().sorted(Comparator.comparingLong(ByteRange::offset)).forEach(range -> {
            ByteRange last = apart.isEmpty() ? null : apart.getLast();
            if (last != null && range.offset() <= last.end()) {
                apart.set(apart.size() - 1,
                        new ByteRange(last.offset(), Math.max(last.end(), range.end()) - last.offset()));
            } else {
                apart.add(range);
            }
        });
        long budget = (long) (apart.stream().mapToLong(ByteRange::length).sum() * spare);
        // filled[i]: the gap before range i
        boolean[] filled = new boolean[apart.size()];
        List<Integer> smallestGap = IntStream.range(1, apart.size()).boxed()
                .sorted(Comparator.comparingLong(i -> gapBefore(apart, i))).toList();
        for (int i : smallestGap) {
            budget -= gapBefore(apart, i);
            if (budget < 0) {
                break;
            }
            filled[i] = true;
        }
        List<ByteRange> joined = new ArrayList<>();
        for (int i = 0; i < apart.size(); i++) {
            ByteRange range = apart.get(i);
            if (filled[i]) {
                ByteRange last = joined.removeLast();
                range = new ByteRange(last.offset(), range.end() - last.offset());
            }
            joined.add(range);
        }
        return joined;
    }

    private static long gapBefore(List<ByteRange> ranges, int i) {
        return ranges.get(i).offset() - ranges.get(i - 1).end();
    }
}
