package de.gxp.modules.umgebung.control;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import de.gxp.api.model.UmgebungOwnPlaceDto;

/**
 * A stored place. OpenStreetMap sometimes has one twice, as a point and as a
 * building: both stay known by their ids, one of them is shown for both.
 *
 * @param gone   the loaded data lack it
 * @param sameAs the id of the one that is shown; {@code null}: this one
 */
record KnownPlace(Place place, boolean gone, String sameAs) {

    /** From the door of a large shop to the middle of its building; the next branch is farther. */
    private static final double SAME_WITHIN_KM = 0.05;

    /** Farther, because managers type the coordinates, often rounded or those of the street. */
    private static final double SAME_AS_OWN_WITHIN_KM = 0.15;

    /** Points first, they tend to be at the door; then the older. */
    private static final Comparator<Place> ORDER = Comparator
            .comparing((Place place) -> List.of("node", "way", "relation").indexOf(place.id().split("/")[0]))
            .thenComparing(place -> place.id().length())
            .thenComparing(Place::id);

    /** The first of those that are one place, with what the others add to it. */
    private static final class Shown {
        private Place place;
        private final boolean gone;

        private Shown(Place place, boolean gone) {
            this.place = place;
            this.gone = gone;
        }
    }

    String shownAs() {
        return sameAs == null ? place.id() : sameAs;
    }

    /** Whether the manager's own place is this one again. */
    boolean isOwn(UmgebungOwnPlaceDto own) {
        String name = Place.searchable(own.getName());
        return !name.isEmpty() && name.equals(Place.searchable(place.name()))
                && place.category().key.equals(own.getCategory().value())
                && MapArea.km(place.lat(), place.lon(), own.getLat(), own.getLon()) <= SAME_AS_OWN_WITHIN_KM;
    }

    /**
     * Finds what is one place: the same category, the same name as the search
     * compares it, and next to each other.
     *
     * @param gone not in the new data; shown only for lack of a new one, to which they add nothing
     */
    static List<KnownPlace> each(Collection<Place> places, Collection<Place> gone) {
        List<KnownPlace> repeated = new ArrayList<>();
        Map<String, List<Shown>> shown = new HashMap<>();
        places.stream().sorted(ORDER).forEach(place -> add(place, false, shown, repeated));
        gone.stream().sorted(ORDER).forEach(place -> add(place, true, shown, repeated));
        List<KnownPlace> all = new ArrayList<>(repeated);
        shown.values().forEach(same -> same.forEach(one -> all.add(new KnownPlace(one.place, one.gone, null))));
        return all;
    }

    private static void add(Place place, boolean gone, Map<String, List<Shown>> shown, List<KnownPlace> repeated) {
        String name = Place.searchable(place.name());
        // a name of signs only compares to nothing
        List<Shown> namesakes = shown.computeIfAbsent(place.category().key + " "
                + (name.isEmpty() ? place.id() : name), key -> new ArrayList<>(1));
        for (Shown one : namesakes) {
            if (MapArea.km(place.lat(), place.lon(), one.place.lat(), one.place.lon()) <= SAME_WITHIN_KM) {
                repeated.add(new KnownPlace(place, gone, one.place.id()));
                if (!gone || one.gone) {
                    one.place = one.place.filledFrom(place);
                }
                return;
            }
        }
        namesakes.add(new Shown(place, gone));
    }
}
