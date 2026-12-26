package de.gxp.modules.surroundings.control;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import de.gxp.api.model.SurroundingsAdoptedPlaceDto;
import de.gxp.api.model.SurroundingsMapPlaceDto;
import de.gxp.api.model.SurroundingsModuleContentDto;
import de.gxp.api.model.SurroundingsPlaceDto;
import de.gxp.api.model.SurroundingsPositionDto;
import jakarta.enterprise.context.ApplicationScoped;

/** Puts together what the map data and the manager say about the places around the property. */
@ApplicationScoped
class Surroundings {

    private static final int MAX_HITS = 20;

    private record Near(Spot spot, double km) {
    }

    private final AreaStore store;

    Surroundings(AreaStore store) {
        this.store = store;
    }

    /**
     * The adopted places the box knows, for guests.
     *
     * @param content with a position
     */
    List<SurroundingsPlaceDto> adopted(SurroundingsModuleContentDto content) {
        Map<String, KnownPlace> current = current(content);
        List<SurroundingsPlaceDto> places = new ArrayList<>();
        for (SurroundingsAdoptedPlaceDto adopted : content.getAdoptedPlaces()) {
            KnownPlace known = current.get(adopted.getPlace());
            if (known != null) {
                Place place = known.place();
                // under the id the manager chose: which of two is shown can change with new data
                places.add(new SurroundingsPlaceDto().id(adopted.getPlace()).name(place.name())
                        .category(SurroundingsPlaceDto.CategoryEnum.fromValue(place.category().key))
                        .lat(place.lat()).lon(place.lon())
                        .distance(metres(content.getPosition(), place.lat(), place.lon()))
                        .address(place.address()).phone(place.phone()).hours(hours(place)));
            }
        }
        return places;
    }

    /** @param content with a position */
    static List<SurroundingsPlaceDto> own(SurroundingsModuleContentDto content) {
        return content.getOwnPlaces().stream().map(own -> new SurroundingsPlaceDto().id(own.getId()).name(own.getName())
                .category(SurroundingsPlaceDto.CategoryEnum.fromValue(own.getCategory().value()))
                .lat(own.getLat()).lon(own.getLon())
                .distance(metres(content.getPosition(), own.getLat(), own.getLon()))
                .address(own.getAddress()).phone(own.getPhone()).hours(null)).toList();
    }

    /** Every adopted place for the manager, also one the box does not know. */
    List<SurroundingsMapPlaceDto> overview(SurroundingsModuleContentDto content) {
        Map<String, KnownPlace> current = current(content);
        return content.getAdoptedPlaces().stream().map(SurroundingsAdoptedPlaceDto::getPlace).map(id -> {
            KnownPlace known = current.get(id);
            SurroundingsMapPlaceDto dto = known == null ? new SurroundingsMapPlaceDto()
                    : described(known.place(), content.getPosition());
            return dto.place(id).adopted(true).gone(known == null || known.gone());
        }).toList();
    }

    /**
     * Those that fit all of it, the nearest first.
     *
     * @param words    each is in the name
     * @param category {@code null} for any
     */
    List<SurroundingsMapPlaceDto> search(SurroundingsModuleContentDto content, List<String> words, String category) {
        SurroundingsPositionDto position = content.getPosition();
        List<String> found = store.spots(words, category).stream()
                .map(spot -> new Near(spot, position == null ? 0 : km(position, spot.lat(), spot.lon())))
                .sorted(Comparator.comparingDouble(Near::km).thenComparing(near -> near.spot().id()))
                .limit(MAX_HITS).map(near -> near.spot().id()).toList();
        Set<String> adopted = current(content).values().stream().map(known -> known.place().id())
                .collect(Collectors.toSet());
        Map<String, KnownPlace> places = store.places(found);
        return found.stream().filter(places::containsKey)
                .map(id -> described(places.get(id).place(), position).adopted(adopted.contains(id)).gone(false))
                .toList();
    }

    /** What the box knows of the adopted places now, by the ids the manager chose. */
    private Map<String, KnownPlace> current(SurroundingsModuleContentDto content) {
        Map<String, KnownPlace> chosen = store.places(content.getAdoptedPlaces().stream()
                .map(SurroundingsAdoptedPlaceDto::getPlace).toList());
        Map<String, KnownPlace> shown = store.places(chosen.values().stream().map(KnownPlace::shownAs).toList());
        Map<String, KnownPlace> current = new HashMap<>();
        chosen.forEach((id, known) -> current.put(id, shown.getOrDefault(known.shownAs(), known)));
        return current;
    }

    private static SurroundingsMapPlaceDto described(Place place, SurroundingsPositionDto position) {
        return new SurroundingsMapPlaceDto().place(place.id()).name(place.name())
                .category(SurroundingsMapPlaceDto.CategoryEnum.fromValue(place.category().key))
                .lat(place.lat()).lon(place.lon())
                .distance(position == null ? null : metres(position, place.lat(), place.lon()))
                .address(place.address()).phone(place.phone()).hours(hours(place));
    }

    private static List<List<String>> hours(Place place) {
        return place.hours() == null ? null : place.hours().days();
    }

    private static double km(SurroundingsPositionDto position, double lat, double lon) {
        return MapArea.km(position.getLat(), position.getLon(), lat, lon);
    }

    static int metres(SurroundingsPositionDto position, double lat, double lon) {
        return (int) Math.round(km(position, lat, lon) * 1000);
    }
}
