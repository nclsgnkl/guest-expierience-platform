package de.gxp.modules.surroundings.control;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * A stored place. OpenStreetMap sometimes has one twice, as a point and as a
 * building: both stay known by their ids, one of them is shown for both.
 *
 * @param gone   the loaded data lack it; the place is then as it was last shown
 * @param sameAs the id of the one that is shown; {@code null}: this one. Of one that is gone
 *               it stays when that one is gone as well, in case it comes back
 */
record KnownPlace(Place place, boolean gone, String sameAs) {

    /** From the door of a large shop to the middle of its building; the next branch is farther. */
    private static final double SAME_WITHIN_KM = 0.05;

    /** Points first, they tend to be at the door; then the older. */
    private static final Comparator<Place> ORDER = Comparator
            .comparing((Place place) -> List.of("node", "way", "relation").indexOf(place.id().split("/")[0]))
            .thenComparing(place -> place.id().length())
            .thenComparing(Place::id);

    /** The first of those that are one place, with what the others add to it. */
    private static final class Shown {
        private Place place;

        private Shown(Place place) {
            this.place = place;
        }
    }

    String shownAs() {
        return sameAs == null ? place.id() : sameAs;
    }

    /** Now that the data lack it: with what was shown for it, under its own id. */
    KnownPlace last(Place shown) {
        return new KnownPlace(shown.as(place.id()), true, sameAs);
    }

    /**
     * Finds what is one place: the same category, the same name as the search
     * compares it, and next to each other.
     *
     * @param gone not in the new data, as they were {@link #last} shown. The one they were shown
     *             as goes on standing for them, whatever it is called now; they add nothing to it
     */
    static List<KnownPlace> each(Collection<Place> places, Collection<KnownPlace> gone) {
        List<KnownPlace> all = new ArrayList<>();
        Map<String, List<Shown>> shown = new HashMap<>();
        Map<String, String> shownAs = new HashMap<>();
        places.stream().sorted(ORDER).forEach(place -> {
            List<Shown> namesakes = shown.computeIfAbsent(kind(place), key -> new ArrayList<>(1));
            Shown one = near(place, namesakes);
            if (one == null) {
                namesakes.add(new Shown(place));
                shownAs.put(place.id(), place.id());
            } else {
                one.place = one.place.filledFrom(place);
                all.add(new KnownPlace(place, false, one.place.id()));
                shownAs.put(place.id(), one.place.id());
            }
        });
        shown.values().forEach(same -> same.forEach(one -> all.add(new KnownPlace(one.place, false, null))));
        for (KnownPlace known : gone) {
            String as = known.sameAs == null ? null : shownAs.get(known.sameAs);
            if (as == null) {
                Shown one = near(known.place, shown.getOrDefault(kind(known.place), List.of()));
                as = one == null ? known.sameAs : one.place.id();
            }
            all.add(new KnownPlace(known.place, true, as));
        }
        return all;
    }

    /** Only places of one kind can be the same; a name of signs only compares to nothing. */
    private static String kind(Place place) {
        String name = Place.searchable(place.name());
        return place.category().key + " " + (name.isEmpty() ? place.id() : name);
    }

    /** {@code null} without one. */
    private static Shown near(Place place, List<Shown> namesakes) {
        return namesakes.stream().filter(one -> MapArea.km(place.lat(), place.lon(), one.place.lat(),
                one.place.lon()) <= SAME_WITHIN_KM).findFirst().orElse(null);
    }
}
