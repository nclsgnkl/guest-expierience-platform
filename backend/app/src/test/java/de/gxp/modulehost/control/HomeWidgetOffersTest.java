package de.gxp.modulehost.control;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;

import org.junit.jupiter.api.Test;

import de.gxp.modulespi.HomeCard;
import de.gxp.modulespi.HomeModule;
import de.gxp.modulespi.HomeWidget;
import de.gxp.modulespi.ModuleContext;
import de.gxp.modulespi.WidgetModule;
import de.gxp.text.control.TemplateControl;

/** What reaches the managers and guests of the widgets modules declare. */
class HomeWidgetOffersTest {

    private static final Map<String, String> TEXT = Map.of("de", "Titel", "en", "Title");

    private record Module(String key, Supplier<List<HomeWidget>> offer) implements WidgetModule<Object>, HomeModule {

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
            return List.of(new HomeCard("card", "phosphorKey", TEXT, TEXT));
        }

        @Override
        public List<HomeWidget> widgets() {
            return offer.get();
        }

        @Override
        public Object widgetData(Object content, String widget, Map<String, List<String>> values) {
            return content;
        }
    }

    private static ModuleHostControl host(Module... modules) {
        return new ModuleHostControl(List.of(modules), null, null, null,
                new ModuleTextControl(null, new TemplateControl()), null);
    }

    @Test
    void aFailingModuleLosesOnlyItsOwnWidgetsAndKeepsItsCards() {
        HomeWidget good = new HomeWidget("good", TEXT, false);

        ModuleHostControl host = host(
                new Module("throws", () -> {
                    throw new IllegalStateException();
                }),
                new Module("nothing", () -> null),
                new Module("works", () -> List.of(good)));

        assertEquals(Map.of("works", List.of(good)), host.homeWidgets());
        assertEquals(Set.of("throws", "nothing", "works"), host.homeCards().keySet());
    }

    @Test
    void anUnusableWidgetIsLeftOutAlone() {
        HomeWidget first = new HomeWidget("first", TEXT, false);
        HomeWidget last = new HomeWidget("last", TEXT, false);

        assertEquals(Map.of("module", List.of(first, last)), host(new Module("module", () -> Arrays.asList(
                first,
                null,
                new HomeWidget(" ", TEXT, false),
                new HomeWidget("no-title", null, false),
                new HomeWidget("one-language", Map.of("de", "Nur Deutsch"), false),
                new HomeWidget("placeholder", Map.of("de", "{stay.unknown}", "en", "Title"), false),
                new HomeWidget("first", TEXT, false),
                last))).homeWidgets());
    }
}
