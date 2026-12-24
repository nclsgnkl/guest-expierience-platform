package de.gxp.modulehost.control;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

import org.junit.jupiter.api.Test;

import de.gxp.modulespi.HomeCard;
import de.gxp.modulespi.HomeModule;
import de.gxp.modulespi.ModuleContext;
import de.gxp.modulespi.SectionModule;
import de.gxp.text.control.TemplateControl;

/** What reaches the managers and guests of the cards modules declare. */
class HomeCardOffersTest {

    private static final Map<String, String> TEXT = Map.of("de", "Karte", "en", "Card");

    private record Module(String key, Supplier<List<HomeCard>> offer) implements SectionModule<Object>, HomeModule {

        @Override
        public Class<Object> contentClass() {
            return Object.class;
        }

        @Override
        public int schemaVersion() {
            return 1;
        }

        @Override
        public Object guestView(Object content, ModuleContext context) {
            return content;
        }

        @Override
        public List<HomeCard> cards() {
            return offer.get();
        }
    }

    private static HomeCard card(String key, Map<String, String> description) {
        return new HomeCard(key, "phosphorKey", TEXT, description);
    }

    private static Map<String, List<HomeCard>> offered(Module... modules) {
        return new ModuleHostControl(List.of(modules), null, null, null,
                new ModuleTextControl(null, new TemplateControl()), null).homeCards();
    }

    @Test
    void aFailingModuleLosesOnlyItsOwnCards() {
        HomeCard good = card("good", TEXT);

        Map<String, List<HomeCard>> offered = offered(
                new Module("throws", () -> {
                    throw new IllegalStateException();
                }),
                new Module("nothing", () -> null),
                new Module("works", () -> List.of(good)));

        assertEquals(Map.of("works", List.of(good)), offered);
    }

    @Test
    void anUnusableCardIsLeftOutAlone() {
        HomeCard first = card("first", TEXT);
        HomeCard last = card("last", Map.of("de", "Bis {stay.checkOut|time}", "en", "By {stay.checkOut|time}"));

        Map<String, List<HomeCard>> offered = offered(new Module("module", () -> Arrays.asList(
                first,
                null,
                card(" ", TEXT),
                card("one-language", Map.of("de", "Nur Deutsch")),
                card("empty-text", Map.of("de", "Karte", "en", "")),
                card("no-text", null),
                card("placeholder", Map.of("de", "{stay.checkout}", "en", "Card")),
                new HomeCard("no-icon", null, TEXT, TEXT),
                card("first", Map.of("de", "Doppelt", "en", "Twice")),
                last)));

        assertEquals(Map.of("module", List.of(first, last)), offered);
    }
}
