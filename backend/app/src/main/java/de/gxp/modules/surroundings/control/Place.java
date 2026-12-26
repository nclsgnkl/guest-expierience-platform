package de.gxp.modules.surroundings.control;

import java.text.Normalizer;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * A place of the map data.
 *
 * @param id      {@code node|way|relation/number}, as in OpenStreetMap
 * @param address {@code null}, like the next two, unless known
 */
record Place(String id, String name, PlaceCategory category, double lat, double lon, String address, String phone,
        OpeningHours hours) {

    private static final int MAX_NAME = 150;
    private static final int MAX_ADDRESS = 200;
    private static final Pattern PHONE = Pattern.compile("\\+?[0-9][0-9 ()/.-]{3,38}[0-9]");
    /** Control characters, among them those that turn the direction of the text after them, and halves of one. */
    private static final Pattern UNPRINTABLE = Pattern.compile("[\\p{Cc}\\p{Cs}\\p{Co}\\p{Cn}\\u202A-\\u202E\\u2066-\\u2069]");
    private static final Pattern SPACE = Pattern.compile("[\\s\\p{Z}]+");
    private static final Pattern MARKS = Pattern.compile("\\p{M}+");
    private static final Pattern NO_WORD = Pattern.compile("[^\\p{L}\\p{N}]+");

    /** Not yet placed; {@code null} unless it has a name and a category. */
    static Place of(String id, Map<String, String> tags) {
        String name = text(tags.get("name"), MAX_NAME);
        PlaceCategory category = PlaceCategory.of(tags);
        return name == null || category == null ? null
                : new Place(id, name, category, Double.NaN, Double.NaN, address(tags),
                        phone(tags.getOrDefault("phone", tags.get("contact:phone"))),
                        OpeningHours.parse(tags.get("opening_hours")));
    }

    Place at(double newLat, double newLon) {
        return new Place(id, name, category, newLat, newLon, address, phone, hours);
    }

    /** The same under another id. */
    Place as(String otherId) {
        return new Place(otherId, name, category, lat, lon, address, phone, hours);
    }

    /** With what the other one, the same place, knows and this one does not. */
    Place filledFrom(Place other) {
        return new Place(id, name, category, lat, lon, address == null ? other.address : address,
                phone == null ? other.phone : phone, hours == null ? other.hours : hours);
    }

    /** Whether a text is one line that shows as it is written. */
    static boolean printable(String text) {
        return !UNPRINTABLE.matcher(text).find();
    }

    /** A name, or what somebody types to find it, so that both can be compared: without case, accents and signs. */
    static String searchable(String name) {
        String plain = MARKS.matcher(Normalizer.normalize(name, Normalizer.Form.NFKD)).replaceAll("");
        return NO_WORD.matcher(plain.toLowerCase(Locale.ROOT).replace("ß", "ss")).replaceAll(" ").strip();
    }

    /** {@code null} without a street or the like: a town alone does not lead there. */
    private static String address(Map<String, String> tags) {
        String street = tags.getOrDefault("addr:street", tags.get("addr:place"));
        if (street == null) {
            return null;
        }
        String town = join(tags.get("addr:postcode"), tags.get("addr:city"));
        String line = join(street, tags.get("addr:housenumber"));
        return text(town.isEmpty() ? line : line + ", " + town, MAX_ADDRESS);
    }

    private static String join(String one, String other) {
        return ((one == null ? "" : one) + " " + (other == null ? "" : other)).strip();
    }

    /** The first of several. */
    private static String phone(String value) {
        String first = value == null ? null : text(value.split(";", 2)[0], MAX_NAME);
        return first != null && PHONE.matcher(first).matches() ? first : null;
    }

    private static String text(String value, int max) {
        if (value == null) {
            return null;
        }
        String clean = SPACE.matcher(UNPRINTABLE.matcher(value).replaceAll(" ")).replaceAll(" ").strip();
        if (clean.codePointCount(0, clean.length()) > max) {
            clean = clean.substring(0, clean.offsetByCodePoints(0, max - 1)).strip() + "…";
        }
        return clean.isEmpty() ? null : clean;
    }
}
