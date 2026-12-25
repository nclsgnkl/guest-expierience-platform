package de.gxp.modulespi;

import java.util.List;

/**
 * @param id     stays the same as long as the place is there
 * @param kind   chooses the symbol: {@code train}, {@code subway}, {@code tram}, {@code boat},
 *               {@code cable-car} or {@code bus}; {@code null} when it is not known
 * @param routes the names of the routes through it, {@code null} while they are not known
 */
public record OfferedPlace(String id, String kind, String name, double lat, double lon, List<String> routes) {
}
