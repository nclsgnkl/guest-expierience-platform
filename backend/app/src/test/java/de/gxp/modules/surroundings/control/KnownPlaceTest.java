package de.gxp.modules.surroundings.control;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.stream.Collectors;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class KnownPlaceTest {

    /** @param metres north of the others */
    private static Place place(String id, String name, PlaceCategory category, double metres, String phone) {
        return new Place(id, name, category, 50 + metres / 111_195, 10, null, phone, null);
    }

    private static String shown(List<Place> places, List<Place> gone) {
        return KnownPlace.each(places, last(gone)).stream().sorted((a, b) -> a.place().id().compareTo(b.place().id()))
                .map(known -> known.place().id() + ">" + known.shownAs()).collect(Collectors.joining(" "));
    }

    private static List<KnownPlace> last(List<Place> gone) {
        return gone.stream().map(place -> new KnownPlace(place, false, null).last(place)).toList();
    }

    @ParameterizedTest
    @CsvSource({
            "Krone, CAFES, 45, node/1>node/1 way/2>node/1",
            "' KRÖNE!', CAFES, 45, node/1>node/1 way/2>node/1",
            "Kronen, CAFES, 0, node/1>node/1 way/2>way/2",
            "Krone, CAFES, 55, node/1>node/1 way/2>way/2",
            "Krone, BARS, 0, node/1>node/1 way/2>way/2" })
    void theSameNameAndCategoryNextToEachOtherIsOnePlace(String name, PlaceCategory category, double metres,
            String expected) {
        assertEquals(expected, shown(List.of(place("node/1", "Krone", PlaceCategory.CAFES, 0, null),
                place("way/2", name, category, metres, null)), List.of()));
    }

    @Test
    void namesOfSignsOnlyAreNotCompared() {
        assertEquals("node/1>node/1 node/2>node/2", shown(List.of(place("node/1", "☕", PlaceCategory.CAFES, 0, null),
                place("node/2", "♥", PlaceCategory.CAFES, 0, null)), List.of()));
    }

    /** Each is near the next, but the last is another branch. */
    @Test
    void theOrderOfTheDataDoesNotMatter() {
        List<Place> places = new ArrayList<>(List.of(place("node/9", "A", PlaceCategory.CAFES, 0, null),
                place("node/10", "A", PlaceCategory.CAFES, 40, "2"), place("way/1", "A", PlaceCategory.CAFES, 80, "3")));
        for (int i = 0; i < 3; i++) {
            assertEquals("node/10>node/9 node/9>node/9 way/1>way/1", shown(places, List.of()));
            Collections.rotate(places, 1);
        }
    }

    @Test
    void theOneShownKnowsWhatBothKnowButNothingThatIsGone() {
        Place point = place("node/1", "Krone", PlaceCategory.CAFES, 0, null);
        Place building = place("way/2", "Krone", PlaceCategory.CAFES, 20, "030 12345");

        assertEquals("030 12345", phone(KnownPlace.each(List.of(building, point), List.of()), "node/1"));
        assertEquals(null, phone(KnownPlace.each(List.of(point), last(List.of(building))), "node/1"));
        assertEquals("node/1>way/2 way/2>way/2", shown(List.of(building), List.of(point)));
    }

    private static String phone(List<KnownPlace> known, String id) {
        return known.stream().map(KnownPlace::place).filter(place -> place.id().equals(id)).findFirst().orElseThrow()
                .phone();
    }
}
