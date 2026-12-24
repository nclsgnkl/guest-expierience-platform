package de.gxp.modules.umgebung.control;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.util.HashMap;
import java.util.Map;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

class PlaceCategoryTest {

    private static Map<String, String> tags(String text) {
        Map<String, String> tags = new HashMap<>();
        for (String tag : text.split(" ")) {
            tags.put(tag.split("=")[0], tag.split("=")[1]);
        }
        return tags;
    }

    @ParameterizedTest
    @CsvSource({
            "amenity=restaurant, RESTAURANTS",
            "amenity=restaurant tourism=hotel, RESTAURANTS",
            "amenity=fast_food, RESTAURANTS",
            "amenity=bar;restaurant, RESTAURANTS",
            "amenity=cafe shop=bakery, CAFES",
            "shop=bakery, SHOPPING",
            "shop=supermarket, SHOPPING",
            "amenity=pub, BARS",
            "amenity=pharmacy, HEALTH",
            "leisure=water_park, SWIMMING",
            "leisure=sports_centre sport=swimming, SWIMMING",
            "natural=beach, SWIMMING",
            "leisure=ice_rink, WINTER",
            "piste:type=sled, WINTER",
            "tourism=zoo, FAMILY",
            "leisure=playground, FAMILY",
            "natural=peak, NATURE",
            "tourism=viewpoint, NATURE",
            "waterway=waterfall tourism=attraction, NATURE",
            "natural=water water=lake, NATURE",
            "man_made=tower tower:type=observation, NATURE",
            "natural=rock wikidata=Q1, NATURE",
            "historic=castle tourism=museum, SIGHTS",
            "historic=ruins wikipedia=de:Ruine, SIGHTS",
            "tourism=museum, CULTURE",
            "amenity=cinema, CULTURE",
    })
    void aPlaceHasTheFirstCategoryThatFits(String tags, PlaceCategory category) {
        assertEquals(category, PlaceCategory.of(tags(tags)));
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "amenity=parking",
            "shop=hairdresser",
            "tourism=hotel",
            "leisure=swimming_pool",
            "leisure=sports_centre sport=tennis",
            "piste:type=downhill",
            "historic=memorial",
            "historic=ruins",
            "natural=rock",
            "natural=water water=pond",
            "amenity=place_of_worship",
            "disused:amenity=restaurant",
            "amenity=restaurant disused=yes",
            "leisure=playground access=private",
    })
    void whatNoGuestLooksForHasNone(String tags) {
        assertNull(PlaceCategory.of(tags(tags)));
    }
}
