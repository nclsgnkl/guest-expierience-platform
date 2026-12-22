package de.gxp.modulespi;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.function.UnaryOperator;

/**
 * Who a guest view is built for.
 *
 * @param stay      {@code null} for a vacant room
 * @param languages the offered language codes, in display order
 * @param resolver  see {@link #resolve}
 */
public record ModuleContext(Room room, Stay stay, List<String> languages,
        UnaryOperator<Map<String, String>> resolver) {

    public record Room(long id, String code, String displayName) {
    }

    public record Stay(long id, String displayName, Instant checkIn, Instant checkOut) {
    }

    /**
     * Fills the placeholders of language-keyed templates: one entry per offered
     * language, falling back to the main language, else to any authored one. A
     * stay placeholder stays as-is in a vacant room.
     */
    public Map<String, String> resolve(Map<String, String> templates) {
        return resolver.apply(templates);
    }
}
