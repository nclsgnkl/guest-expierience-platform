package de.gxp.modules.weather.control;

import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/** Reads the list of forecast stations and searches it. */
final class Stations {

    /**
     * @param search    the name as the search compares it
     * @param lat       in decimal degrees, as {@code lon}
     * @param elevation in metres
     */
    record Station(String id, String name, String search, double lat, double lon, int elevation) {
    }

    /** @param kilometres {@code null} in a search by name */
    record Hit(Station station, Integer kilometres) {
    }

    private static final int MAX_HITS = 10;
    private static final double EARTH_RADIUS_KM = 6371;

    private static final int NAME_LENGTH = 20;
    /** ID (right-aligned), ICAO, name, latitude, longitude, elevation. */
    private static final Pattern ROW = Pattern.compile(
            "( *[A-Z0-9]{3,5})(?<=^.{5}) .{4} (.{" + NAME_LENGTH + "})"
                    + " +(-?\\d{1,3}\\.\\d\\d) +(-?\\d{1,3}\\.\\d\\d) +(-?\\d{1,4}) *");
    /** A cut last word shorter than this says too little. */
    private static final int MIN_CUT_WORD_LENGTH = 3;

    private static final Pattern MARKS = Pattern.compile("\\p{M}+");
    private static final Pattern SEPARATORS = Pattern.compile("[^\\p{L}\\p{N}]+");

    /** As the contract demands it of what is stored. */
    private static final Pattern ID = Pattern.compile("[A-Z0-9]{3,5}");

    private Stations() {
    }

    static boolean isId(String text) {
        return ID.matcher(text).matches();
    }

    /** Rows that are no station are left out: the head, or everything when the answer is something else. */
    static List<Station> parse(byte[] catalogue) {
        // the source announces UTF-8 but sends this
        return new String(catalogue, StandardCharsets.ISO_8859_1).lines()
                .map(Stations::station)
                .filter(Objects::nonNull)
                .toList();
    }

    private static Station station(String row) {
        Matcher fields = ROW.matcher(row);
        if (!fields.matches()) {
            return null;
        }
        String name = fields.group(2).strip();
        double lat = degrees(fields.group(3));
        double lon = degrees(fields.group(4));
        if (name.isEmpty() || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
            return null;
        }
        return new Station(fields.group(1).strip(), name, normalise(name), lat, lon, Integer.parseInt(fields.group(5)));
    }

    /** {@code -0.31} is 31 minutes south or west; the source also writes {@code 41.60} for 42 degrees. */
    private static double degrees(String degreesAndMinutes) {
        int point = degreesAndMinutes.indexOf('.');
        double value = Math.abs(Integer.parseInt(degreesAndMinutes.substring(0, point)))
                + Integer.parseInt(degreesAndMinutes.substring(point + 1)) / 60.0;
        // four decimals are 11 m, the source's minutes 1.8 km
        double rounded = Math.round(value * 10_000) / 10_000.0;
        return degreesAndMinutes.startsWith("-") ? -rounded : rounded;
    }

    /** The stations whose name holds every word of the query, the best match first. */
    static List<Hit> named(List<Station> stations, String query) {
        String wanted = normalise(query);
        if (wanted.isEmpty()) {
            return List.of();
        }
        String[] words = wanted.split(" ");
        return stations.stream()
                .filter(station -> Stream.of(words).allMatch(word -> holds(station, word)))
                .sorted(Comparator
                        .comparing((Station station) -> !station.search().equals(wanted))
                        .thenComparing(station -> !station.search().startsWith(wanted))
                        .thenComparingInt(station -> station.search().length())
                        .thenComparing(Station::search)
                        .thenComparing(Station::id))
                .limit(MAX_HITS)
                .map(station -> new Hit(station, null))
                .toList();
    }

    /** A name that fills its column may be cut: its last word then only has to begin the wanted one. */
    private static boolean holds(Station station, String word) {
        if (station.search().contains(word)) {
            return true;
        }
        String last = station.search().substring(station.search().lastIndexOf(' ') + 1);
        return station.name().length() == NAME_LENGTH && last.length() >= MIN_CUT_WORD_LENGTH
                && word.startsWith(last);
    }

    static List<Hit> nearest(List<Station> stations, double lat, double lon) {
        record Distant(Station station, double kilometres) {
        }
        return stations.stream()
                .map(station -> new Distant(station, kilometres(lat, lon, station.lat(), station.lon())))
                .sorted(Comparator.comparingDouble(Distant::kilometres)
                        .thenComparing(distant -> distant.station().id()))
                .limit(MAX_HITS)
                .map(distant -> new Hit(distant.station(), (int) Math.round(distant.kilometres())))
                .toList();
    }

    private static double kilometres(double lat1, double lon1, double lat2, double lon2) {
        double sinLat = Math.sin(Math.toRadians(lat2 - lat1) / 2);
        double sinLon = Math.sin(Math.toRadians(lon2 - lon1) / 2);
        double a = sinLat * sinLat
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2)) * sinLon * sinLon;
        return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
    }

    /** Lower case, umlauts spelled out as the source mostly does, no accents, single spaces. */
    private static String normalise(String text) {
        // compose first, so that a decomposed umlaut is spelled out too
        String spelled = Normalizer.normalize(text.toLowerCase(Locale.ROOT), Normalizer.Form.NFC)
                .replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss");
        String plain = MARKS.matcher(Normalizer.normalize(spelled, Normalizer.Form.NFD)).replaceAll("");
        return SEPARATORS.matcher(plain).replaceAll(" ").strip();
    }
}
