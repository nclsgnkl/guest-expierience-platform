package de.gxp.modules.umgebung.control;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import de.gxp.api.model.UmgebungAdoptedPlaceDto;
import de.gxp.api.model.UmgebungMapPlaceDto;
import de.gxp.api.model.UmgebungModuleContentDto;
import de.gxp.api.model.UmgebungPlaceDto;
import de.gxp.api.model.UmgebungPositionDto;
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
    List<UmgebungPlaceDto> adopted(UmgebungModuleContentDto content) {
        Map<String, KnownPlace> current = current(content);
        List<UmgebungPlaceDto> places = new ArrayList<>();
        for (UmgebungAdoptedPlaceDto adopted : content.getAdoptedPlaces()) {
            KnownPlace known = current.get(adopted.getPlace());
            if (known != null) {
                Place place = known.place();
                // under the id the manager chose: which of two is shown can change with new data
                places.add(new UmgebungPlaceDto().id(adopted.getPlace()).name(place.name())
                        .category(UmgebungPlaceDto.CategoryEnum.fromValue(place.category().key))
                        .lat(place.lat()).lon(place.lon())
                        .distance(metres(content.getPosition(), place.lat(), place.lon()))
                        .address(place.address()).phone(place.phone()).hours(hours(place)));
            }
        }
        return places;
    }

    /** @param content with a position */
    static List<UmgebungPlaceDto> own(UmgebungModuleContentDto content) {
        return content.getOwnPlaces().stream().map(own -> new UmgebungPlaceDto().id(own.getId()).name(own.getName())
                .category(UmgebungPlaceDto.CategoryEnum.fromValue(own.getCategory().value()))
                .lat(own.getLat()).lon(own.getLon())
                .distance(metres(content.getPosition(), own.getLat(), own.getLon()))
                .address(own.getAddress()).phone(own.getPhone()).hours(null)).toList();
    }

    /** Every adopted place for the manager, also one the box does not know. */
    List<UmgebungMapPlaceDto> overview(UmgebungModuleContentDto content) {
        Map<String, KnownPlace> current = current(content);
        return content.getAdoptedPlaces().stream().map(UmgebungAdoptedPlaceDto::getPlace).map(id -> {
            KnownPlace known = current.get(id);
            UmgebungMapPlaceDto dto = known == null ? new UmgebungMapPlaceDto()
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
    List<UmgebungMapPlaceDto> search(UmgebungModuleContentDto content, List<String> words, String category) {
        UmgebungPositionDto position = content.getPosition();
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
    private Map<String, KnownPlace> current(UmgebungModuleContentDto content) {
        Map<String, KnownPlace> chosen = store.places(content.getAdoptedPlaces().stream()
                .map(UmgebungAdoptedPlaceDto::getPlace).toList());
        Map<String, KnownPlace> shown = store.places(chosen.values().stream().map(KnownPlace::shownAs).toList());
        Map<String, KnownPlace> current = new HashMap<>();
        chosen.forEach((id, known) -> current.put(id, shown.getOrDefault(known.shownAs(), known)));
        return current;
    }

    private static UmgebungMapPlaceDto described(Place place, UmgebungPositionDto position) {
        return new UmgebungMapPlaceDto().place(place.id()).name(place.name())
                .category(UmgebungMapPlaceDto.CategoryEnum.fromValue(place.category().key))
                .lat(place.lat()).lon(place.lon())
                .distance(position == null ? null : metres(position, place.lat(), place.lon()))
                .address(place.address()).phone(place.phone()).hours(hours(place));
    }

    private static List<List<String>> hours(Place place) {
        return place.hours() == null ? null : place.hours().days();
    }

    private static double km(UmgebungPositionDto position, double lat, double lon) {
        return MapArea.km(position.getLat(), position.getLon(), lat, lon);
    }

    static int metres(UmgebungPositionDto position, double lat, double lon) {
        return (int) Math.round(km(position, lat, lon) * 1000);
    }
}
