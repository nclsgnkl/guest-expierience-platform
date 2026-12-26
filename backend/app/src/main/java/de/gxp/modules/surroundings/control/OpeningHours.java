package de.gxp.modules.surroundings.control;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * The opening hours of an ordinary week.
 *
 * @param days Monday to Sunday, each a list of times like {@code 09:00-18:00} in
 *             their order, empty when closed; an end not after the beginning is on the next day
 */
record OpeningHours(List<List<String>> days) {

    private static final int MAX_LENGTH = 400;
    private static final List<String> NAMES = List.of("mo", "tu", "we", "th", "fr", "sa", "su");
    private static final String DAY = "(?:mo|tu|we|th|fr|sa|su)";
    private static final String DAYS = "(?:" + DAY + "(?:-" + DAY + ")?|ph)";
    private static final String TIMES = "\\d{1,2}:\\d{2}-\\d{1,2}:\\d{2}";
    /** Days, times or both, each a list; the next rule follows after {@code ;}, or {@code ,} when it adds to this one. */
    private static final Pattern RULE = Pattern.compile("(?:(" + DAYS + "(?:," + DAYS + ")*):? ?)?"
            + "(" + TIMES + "(?:," + TIMES + ")*|24/7|off|closed)(;|,(?=" + DAYS + ")|$)");

    /** From minute to minute of a day; the end may lie on the next. */
    private record Span(int from, int to) {

        private static String time(int minutes) {
            return "%02d:%02d".formatted(minutes / 60, minutes % 60);
        }

        @Override
        public String toString() {
            return time(from) + "-" + time(to > 24 * 60 ? to - 24 * 60 : to);
        }
    }

    /**
     * Understands the common form with weekdays, in the syntax of OpenStreetMap.
     * What it says of public holidays is left out.
     *
     * @return {@code null} for everything else, like seasons, school holidays and
     *         remarks: half understood would be wrong
     */
    static OpeningHours parse(String text) {
        if (text == null || text.length() > MAX_LENGTH) {
            return null;
        }
        String compact = text.strip().toLowerCase(Locale.ROOT).replaceAll("\\s+", " ")
                .replaceAll(" ?([-,;]) ?", "$1").replaceAll(";+$", "");
        List<List<Span>> week = new ArrayList<>(Collections.nCopies(7, List.of()));
        Matcher rule = RULE.matcher(compact);
        boolean adds = false;
        int end = 0;
        while (end < compact.length()) {
            if (!rule.find() || rule.start() != end) {
                return null;
            }
            List<Span> spans = spans(rule.group(2));
            if (spans == null) {
                return null;
            }
            for (int day : days(rule.group(1))) {
                List<Span> all = new ArrayList<>(adds && !spans.isEmpty() ? week.get(day) : List.of());
                all.addAll(spans);
                week.set(day, all);
            }
            adds = rule.group(3).equals(",");
            end = rule.end();
        }
        return ordered(week);
    }

    private static List<Integer> days(String list) {
        List<Integer> days = new ArrayList<>();
        for (String part : (list == null ? "mo-su" : list).split(",")) {
            String[] ends = part.split("-");
            int first = NAMES.indexOf(ends[0]);
            if (first >= 0) {
                int more = Math.floorMod(NAMES.indexOf(ends[ends.length - 1]) - first, 7);
                for (int day = first; day <= first + more; day++) {
                    days.add(day % 7);
                }
            }
        }
        return days;
    }

    /** {@code null} when a time makes no sense. */
    private static List<Span> spans(String list) {
        if (list.equals("off") || list.equals("closed")) {
            return List.of();
        }
        if (list.equals("24/7")) {
            return List.of(new Span(0, 24 * 60));
        }
        List<Span> spans = new ArrayList<>();
        for (String times : list.split(",")) {
            String[] ends = times.split("-");
            int from = minutes(ends[0]);
            int to = minutes(ends[1]);
            if (from < 0 || to < 0 || from >= 24 * 60 || from == to) {
                return null;
            }
            to = to < from ? to + 24 * 60 : to;
            if (to - from >= 24 * 60 && from > 0) {
                return null;
            }
            spans.add(new Span(from, to));
        }
        return spans;
    }

    /** Past midnight some go on counting, up to 30:00. */
    private static int minutes(String time) {
        String[] parts = time.split(":");
        int hour = Integer.parseInt(parts[0]);
        int minute = Integer.parseInt(parts[1]);
        return minute > 59 || hour * 60 + minute > 30 * 60 ? -1 : hour * 60 + minute;
    }

    /** {@code null} when times overlap or there are none at all. */
    private static OpeningHours ordered(List<List<Span>> week) {
        List<List<String>> days = new ArrayList<>();
        for (List<Span> day : week) {
            List<Span> spans = day.stream().sorted((a, b) -> Integer.compare(a.from(), b.from())).toList();
            for (int i = 1; i < spans.size(); i++) {
                if (spans.get(i).from() < spans.get(i - 1).to()) {
                    return null;
                }
            }
            days.add(spans.stream().map(Span::toString).toList());
        }
        return days.stream().allMatch(List::isEmpty) ? null : new OpeningHours(days);
    }

    /** From what {@link #json} wrote. */
    static OpeningHours ofJson(String json) {
        return new OpeningHours(Stream.of(json.replaceAll("[\\s\"]", "").replaceAll("^\\[\\[|\\]\\]$", "")
                .split("\\],\\[", -1)).map(day -> day.isEmpty() ? List.<String>of() : List.of(day.split(","))).toList());
    }

    /** As stored; there is nothing in it that would need escaping. */
    String json() {
        return days.stream().map(day -> day.stream().map(times -> '"' + times + '"')
                .collect(Collectors.joining(",", "[", "]"))).collect(Collectors.joining(",", "[", "]"));
    }
}
