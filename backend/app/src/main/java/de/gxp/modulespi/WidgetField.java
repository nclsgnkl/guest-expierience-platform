package de.gxp.modulespi;

import java.util.List;
import java.util.Map;

/**
 * Something managers and guests can set in a widget. Its value is always a list:
 * {@code true} or nothing for a toggle, one value for a single choice, any number
 * for a multiple one. Texts are needed in every supported language and have no
 * placeholders.
 *
 * @param name      names the field within its widget; stored with the values, so it
 *                  must not change
 * @param hint      of a multiple choice, what choosing nothing means; {@code null}
 *                  without one
 * @param dependsOn the name of an earlier single choice that decides which choices
 *                  there are, itself depending on none; {@code null} without one
 * @param choices   empty for a toggle; {@code null} while they are not known: the
 *                  settings stay closed then, because saving would delete what was
 *                  chosen
 */
public record WidgetField(String name, Kind kind, Map<String, String> label, Map<String, String> hint,
        String dependsOn, List<Choice> choices) {

    public enum Kind {
        TOGGLE, SINGLE, MULTIPLE
    }

    /**
     * @param value        stored when chosen, so it must keep its meaning
     * @param availableFor in a dependent field the values of the other one with
     *                     which there is this choice; else {@code null}
     */
    public record Choice(String value, Map<String, String> label, List<String> availableFor) {

        /** A choice with a proper name, which no language translates. */
        public static Choice named(String value, String name, List<String> availableFor) {
            return new Choice(value, Map.of("de", name, "en", name), availableFor);
        }
    }
}
