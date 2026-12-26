package de.gxp.modules.surroundings.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.util.HashMap;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

class PlaceTest {

    private static Place place(String... tags) {
        Map<String, String> all = new HashMap<>(Map.of("amenity", "restaurant", "name", "Krone"));
        for (int i = 0; i < tags.length; i += 2) {
            all.put(tags[i], tags[i + 1]);
        }
        return Place.of("node/1", all);
    }

    @Test
    void withoutANameItIsNoPlace() {
        assertNull(Place.of("node/1", Map.of("amenity", "restaurant")));
        assertNull(place("name", " \n "));
    }

    @Test
    void aNameIsOneShortPrintableLine() {
        assertEquals("Zur Krone", place("name", " Zur\n\u202EKrone\u0000").name());
        assertEquals("🍕".repeat(149) + "…", place("name", "🍕".repeat(5000)).name());
    }

    @Test
    void anAddressNeedsMoreThanATown() {
        assertEquals("Marktstraße 3, 12345 Musterstadt", place("addr:street", "Marktstraße", "addr:housenumber", "3",
                "addr:postcode", "12345", "addr:city", "Musterstadt").address());
        assertEquals("Am Walde", place("addr:place", "Am Walde").address());
        assertNull(place("addr:postcode", "12345", "addr:city", "Musterstadt").address());
    }

    @Test
    void theFirstPhoneNumberCounts() {
        assertEquals("+49 30 1234-5", place("phone", "+49 30 1234-5; +49 30 999").phone());
        assertEquals("030 12345", place("contact:phone", "030 12345").phone());
        assertNull(place("phone", "auf Anfrage").phone());
        assertNull(place("phone", "javascript:1").phone());
    }

    @ParameterizedTest
    @CsvSource({ "Café Zur Mühle, cafe zur muhle", "GROSSE STRAẞE, grosse strasse", "'Bäcker''s  „Stübchen“ 2', backer s stubchen 2" })
    void theSearchComparesWithoutCaseAccentsAndSigns(String name, String search) {
        assertEquals(search, Place.searchable(name));
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "Mo-Fr 09:00-18:00; Sa 10:00-14:00 | 09:00-18:00 09:00-18:00 09:00-18:00 09:00-18:00 09:00-18:00 10:00-14:00 -",
            "Mo-Su 10:00-20:00; Tu off | 10:00-20:00 - 10:00-20:00 10:00-20:00 10:00-20:00 10:00-20:00 10:00-20:00",
            "Mo-Su 10:00-20:00, Tu closed | 10:00-20:00 - 10:00-20:00 10:00-20:00 10:00-20:00 10:00-20:00 10:00-20:00",
            "Mo 09:00-12:00,14:00-18:00 | 09:00-12:00,14:00-18:00 - - - - - -",
            "Mo,Tu 9:00-12:00, Mo 14:00-18:00 | 09:00-12:00,14:00-18:00 09:00-12:00 - - - - -",
            "Mo-We 09:00-12:00; We 14:00-18:00 | 09:00-12:00 09:00-12:00 14:00-18:00 - - - -",
            "Fr-Mo 18:00-02:00 | 18:00-02:00 - - - 18:00-02:00 18:00-02:00 18:00-02:00",
            "Sa 18:00-26:00 | - - - - - 18:00-02:00 -",
            "Sa,Mo-Su 08:00-24:00 | 08:00-24:00 08:00-24:00 08:00-24:00 08:00-24:00 08:00-24:00 08:00-24:00 08:00-24:00",
            "24/7 | 00:00-24:00 00:00-24:00 00:00-24:00 00:00-24:00 00:00-24:00 00:00-24:00 00:00-24:00",
            "Su,PH 10:00-12:00; PH off; | - - - - - - 10:00-12:00",
            "mo - tu:  10:00 - 12:00 | 10:00-12:00 10:00-12:00 - - - - -",
    })
    void hoursOfAnOrdinaryWeek(String text, String days) {
        OpeningHours hours = OpeningHours.parse(text);

        assertEquals(days, String.join(" ", hours.days().stream()
                .map(day -> day.isEmpty() ? "-" : String.join(",", day)).toList()));
        assertEquals(hours, OpeningHours.ofJson(hours.json()));
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "Apr-Oct: Mo-Fr 09:00-18:00",
            "Mo-Fr 09:00-18:00; SH off",
            "Mo-Fr 09:00-18:00 \"nach Vereinbarung\"",
            "Mo-Fr 09:00+",
            "Mo-Fr sunrise-sunset",
            "Mo-Fr 09:00-18:00; Dec 24 off",
            "Mo-Fr 9-18 Uhr",
            "Mo-Fr 09:00-18:00 || Sa 10:00-12:00",
            "Mo[1] 09:00-18:00",
            "Mo-PH 09:00-18:00",
            "Mo 09:00-14:00,12:00-18:00",
            "Mo 25:00-26:00",
            "Mo 09:60-18:00",
            "Mo 09:00-09:00",
            "off",
            "PH 10:00-12:00",
            "Mo",
            "",
    })
    void otherHoursAreLeftOut(String text) {
        assertNull(OpeningHours.parse(text));
    }

    @Test
    void endlessHoursAreLeftOut() {
        assertNull(OpeningHours.parse("Mo 09:00-18:00;".repeat(10_000)));
    }
}
