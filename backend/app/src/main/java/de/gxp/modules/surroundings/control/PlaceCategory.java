package de.gxp.modules.surroundings.control;

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Predicate;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * What a guest may look for, and the tags of OpenStreetMap that stand for it. A
 * place has one category, the first that fits: the café in a bakery is a café.
 * Left out on purpose is what only looks like a place to go: pools of hotels and
 * single basins, single ski slopes, memorial stones, ordinary churches, ponds,
 * nature reserves (their middle leads nowhere), hairdressers and the like, and the
 * parts of a zoo or garden, which would crowd out the sights farther away.
 */
enum PlaceCategory {

    HEALTH("health", any("amenity", "pharmacy", "doctors", "dentist", "clinic", "hospital")),
    RESTAURANTS("restaurants", any("amenity", "restaurant", "fast_food", "food_court", "biergarten")),
    CAFES("cafes", any("amenity", "cafe", "ice_cream")),
    BARS("bars", any("amenity", "bar", "pub", "nightclub")),
    SWIMMING("swimming",
            any("leisure", "water_park", "swimming_area", "bathing_place", "beach_resort", "sauna"),
            any("amenity", "public_bath"),
            any("natural", "beach"),
            any("leisure", "sports_centre").and("sport", "swimming")),
    WINTER("winter",
            any("landuse", "winter_sports"),
            any("site", "piste"),
            any("piste:type", "sled"),
            any("leisure", "ice_rink"),
            any("amenity", "ski_rental"),
            any("shop", "ski")),
    FAMILY("family",
            any("tourism", "zoo", "theme_park", "aquarium"),
            any("leisure", "playground", "miniature_golf", "trampoline_park", "indoor_play", "escape_game",
                    "bowling_alley", "maze"),
            any("attraction", "summer_toboggan", "maze"),
            any("sport", "climbing_adventure")),
    NATURE("nature",
            any("tourism", "viewpoint"),
            any("tower:type", "observation"),
            any("natural", "peak", "volcano").named(),
            any("natural", "cave_entrance"),
            any("waterway", "waterfall"),
            any("water", "lake"),
            // most are basins for floods and fire water
            any("water", "reservoir").known(),
            any("leisure", "park"),
            // each bed of one has this tag too
            any("garden:type", "botanical").known(),
            any("natural", "rock", "stone", "cliff", "arch", "gorge", "spring").known(),
            any("leisure", "garden").known()),
    SIGHTS("sights",
            any("tourism", "attraction").known(),
            any("tourism", "attraction").described(),
            any("historic", "castle", "fort", "palace"),
            any("building", "cathedral"),
            any("man_made", "lighthouse"),
            any("historic", "ruins", "monument", "archaeological_site", "manor", "tower", "city_gate", "citywalls",
                    "monastery", "mine", "aqueduct", "ship").known(),
            any("amenity", "monastery").known()),
    CULTURE("culture",
            any("tourism", "museum", "gallery"),
            any("amenity", "theatre", "cinema", "arts_centre", "concert_hall", "music_venue", "planetarium")),
    SHOPPING("shopping",
            any("amenity", "marketplace"),
            any("shop", "supermarket", "convenience", "general", "department_store", "mall", "kiosk", "newsagent",
                    "bakery", "pastry", "butcher", "greengrocer", "farm", "deli", "cheese", "seafood", "wine",
                    "alcohol", "beverages", "tea", "coffee", "confectionery", "chocolate", "chemist", "books",
                    "gift", "clothes", "shoes", "outdoor", "sports", "toys"));

    /** Every category needs one of these. */
    static final Set<String> KEYS = Arrays.stream(values()).flatMap(category -> category.rules.stream())
            .map(Rule::key).collect(Collectors.toUnmodifiableSet());

    /** Signs of a place of its own: enclosures, flower beds and boulders have none of them. */
    private static final Set<String> DESCRIBING = Set.of("historic", "heritage", "building", "man_made",
            "opening_hours", "website", "contact:website");

    /** As the database and the manager's settings name it. */
    final String key;
    private final List<Rule> rules;

    PlaceCategory(String key, Rule... rules) {
        this.key = key;
        this.rules = List.of(rules);
    }

    private record Rule(String key, Set<String> values, Predicate<Map<String, String>> condition) {

        Rule and(String otherKey, String value) {
            return new Rule(key, values, tags -> has(tags, otherKey, Set.of(value)));
        }

        /** Only one that somebody wrote about: there are many more than a guest would care for. */
        Rule known() {
            return new Rule(key, values, tags -> tags.containsKey("wikidata") || tags.containsKey("wikipedia"));
        }

        /** Only one that says more than that it is an attraction, and is no animal or ride of a park. */
        Rule described() {
            return new Rule(key, values, tags -> !tags.containsKey("attraction")
                    && DESCRIBING.stream().anyMatch(tags::containsKey));
        }

        /** Only one with a word for a name: some summits have their height there. */
        Rule named() {
            return new Rule(key, values, tags -> tags.containsKey("name")
                    && tags.get("name").codePoints().anyMatch(Character::isLetter));
        }

        boolean fits(Map<String, String> tags) {
            return has(tags, key, values) && condition.test(tags);
        }
    }

    private static Rule any(String key, String... values) {
        return new Rule(key, Set.of(values), tags -> true);
    }

    /** One tag may list several values. */
    private static boolean has(Map<String, String> tags, String key, Set<String> values) {
        String value = tags.get(key);
        return value != null && (values.contains(value)
                || value.indexOf(';') >= 0 && Stream.of(value.split(";")).map(String::strip).anyMatch(values::contains));
    }

    static PlaceCategory ofKey(String key) {
        return Arrays.stream(values()).filter(category -> category.key.equals(key)).findFirst().orElseThrow();
    }

    /** {@code null}: nothing for a guest, not open to him or not there any more. */
    static PlaceCategory of(Map<String, String> tags) {
        if (has(tags, "access", Set.of("private", "no")) || has(tags, "disused", Set.of("yes"))
                || has(tags, "abandoned", Set.of("yes"))) {
            return null;
        }
        for (PlaceCategory category : values()) {
            if (category.rules.stream().anyMatch(rule -> rule.fits(tags))) {
                return category;
            }
        }
        return null;
    }
}
