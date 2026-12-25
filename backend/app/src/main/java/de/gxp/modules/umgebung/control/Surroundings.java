package de.gxp.modules.umgebung.control;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import de.gxp.api.model.UmgebungAdditionDto;
import de.gxp.api.model.UmgebungExtrasDto;
import de.gxp.api.model.UmgebungModuleContentDto;
import de.gxp.api.model.UmgebungOwnPlaceDto;
import de.gxp.api.model.UmgebungPlaceDto;
import de.gxp.api.model.UmgebungPlaceHitDto;
import de.gxp.api.model.UmgebungPositionDto;
import de.gxp.api.model.UmgebungVanishedPlaceDto;
import jakarta.enterprise.context.ApplicationScoped;

/** Puts together what the map data and the manager say about the places around the property. */
@ApplicationScoped
class Surroundings {

    private static final double MAX_KM = 25;
    private static final int MAX_PER_CATEGORY = 150;
    private static final int MAX_HITS = 20;

    /**
     * What guests get.
     *
     * @param version  changes with the content and the map data
     * @param places   recommended ones first, each group by distance
     * @param imported whether there are any but the manager's
     * @param extras   what the manager says, by the ids of places
     */
    record Listing(String version, List<UmgebungPlaceDto> places, boolean imported,
            Map<String, UmgebungExtrasDto> extras) {
    }

    private record Near(Spot spot, double km) {
    }

    private final AreaStore store;
    /** The last one: every kiosk asks every 30 seconds, and it rarely changes. */
    private volatile Listing last;

    Surroundings(AreaStore store) {
        this.store = store;
    }

    /** @param content with a position */
    Listing listing(UmgebungModuleContentDto content) {
        // before the places: new ones that come in between make the next answer another one
        String version = version(content, store.state(AreaPart.PLACES).loadedAt());
        Listing known = last;
        if (known == null || !known.version().equals(version)) {
            known = list(content, version);
            last = known;
        }
        return known;
    }

    private Listing list(UmgebungModuleContentDto content, String version) {
        Map<String, KnownPlace> named = named(content);
        Set<String> left = leftOut(content, hidden(content, named));
        Map<String, List<Near>> nearest = near(content, left, content.getCategories().stream()
                .map(UmgebungModuleContentDto.CategoriesEnum::value).toList());

        // the place that is shown, to the addition; the first counts when new data made one of two
        Map<String, UmgebungAdditionDto> additions = new LinkedHashMap<>();
        for (UmgebungAdditionDto addition : content.getAdditions()) {
            KnownPlace known = named.get(addition.getPlace());
            if (known != null && !left.contains(known.shownAs())) {
                additions.putIfAbsent(known.shownAs(), addition);
            }
        }
        Set<String> ids = new HashSet<>(additions.keySet());
        nearest.values().forEach(places -> places.stream().limit(MAX_PER_CATEGORY)
                .forEach(near -> ids.add(near.spot().id())));

        UmgebungPositionDto position = content.getPosition();
        List<UmgebungPlaceDto> places = new ArrayList<>();
        Map<String, UmgebungExtrasDto> extras = new HashMap<>();
        for (KnownPlace known : store.places(ids).values()) {
            Place place = known.place();
            UmgebungAdditionDto addition = additions.get(place.id());
            // under the id the manager chose: which of two is shown can change with new data
            String id = addition == null ? place.id() : addition.getPlace();
            places.add(new UmgebungPlaceDto().id(id).name(place.name())
                    .category(UmgebungPlaceDto.CategoryEnum.fromValue(place.category().key))
                    .lat(place.lat()).lon(place.lon()).distance(metres(position, place.lat(), place.lon()))
                    .address(place.address()).phone(place.phone())
                    .hours(place.hours() == null ? null : place.hours().days()));
            if (addition != null) {
                extras.put(id, addition.getExtras());
            }
        }
        for (UmgebungOwnPlaceDto own : content.getOwnPlaces()) {
            places.add(new UmgebungPlaceDto().id(own.getId()).name(own.getName())
                    .category(UmgebungPlaceDto.CategoryEnum.fromValue(own.getCategory().value()))
                    .lat(own.getLat()).lon(own.getLon()).distance(metres(position, own.getLat(), own.getLon()))
                    .address(own.getAddress()).phone(own.getPhone()).hours(null));
            extras.put(own.getId(), own.getExtras());
        }
        places.sort(Comparator
                .comparing((UmgebungPlaceDto place) -> !extras.containsKey(place.getId())
                        || !extras.get(place.getId()).getRecommended())
                .thenComparing(UmgebungPlaceDto::getDistance).thenComparing(UmgebungPlaceDto::getId));
        return new Listing(version, List.copyOf(places), !nearest.isEmpty(), Map.copyOf(extras));
    }

    /** What is known of the places the content names, by the ids it uses. */
    private Map<String, KnownPlace> named(UmgebungModuleContentDto content) {
        Set<String> ids = new HashSet<>(content.getHiddenPlaces());
        content.getAdditions().forEach(addition -> ids.add(addition.getPlace()));
        return store.places(ids);
    }

    /** The places that are shown for the hidden ones, or were. */
    private static Set<String> hidden(UmgebungModuleContentDto content, Map<String, KnownPlace> named) {
        return content.getHiddenPlaces().stream().filter(named::containsKey).map(id -> named.get(id).shownAs())
                .collect(Collectors.toSet());
    }

    /**
     * The own places that stand for places of the map data, by the ids of these. A
     * hidden one is not among them: it would not be shown anyway.
     */
    private Map<String, String> replaced(UmgebungModuleContentDto content, Set<String> hidden) {
        List<KnownPlace> namesakes = store.placesCalled(content.getOwnPlaces().stream()
                .map(own -> Place.searchable(own.getName())).filter(name -> !name.isEmpty()).toList());
        Map<String, String> replaced = new HashMap<>();
        for (UmgebungOwnPlaceDto own : content.getOwnPlaces()) {
            namesakes.stream().filter(known -> known.isOwn(own) && !hidden.contains(known.place().id()))
                    .forEach(known -> replaced.putIfAbsent(known.place().id(), own.getId()));
        }
        return replaced;
    }

    /** What guests do not get of the map data: the hidden places and those the manager has as own ones. */
    private Set<String> leftOut(UmgebungModuleContentDto content, Set<String> hidden) {
        Set<String> left = new HashSet<>(hidden);
        left.addAll(replaced(content, hidden).keySet());
        return left;
    }

    /** Within reach of guests, by category and the nearest first; no entry for a category without any. */
    private Map<String, List<Near>> near(UmgebungModuleContentDto content, Set<String> left,
            Collection<String> categories) {
        return store.spots(categories).stream()
                .filter(spot -> !left.contains(spot.id()))
                .map(spot -> new Near(spot, km(content.getPosition(), spot.lat(), spot.lon())))
                .filter(near -> near.km() <= MAX_KM)
                .sorted(Comparator.comparingDouble(Near::km).thenComparing(near -> near.spot().id()))
                .collect(Collectors.groupingBy(near -> near.spot().category()));
    }

    /** By category, without an entry for one that has none. */
    Map<String, Integer> counts(UmgebungModuleContentDto content, Collection<String> categories) {
        return near(content, leftOut(content, hidden(content, named(content))), categories).entrySet().stream()
                .collect(Collectors.toMap(Map.Entry::getKey, category -> category.getValue().size()));
    }

    /** Places that hold every word in their names, the nearest first. */
    List<UmgebungPlaceHitDto> search(UmgebungModuleContentDto content, List<String> words) {
        UmgebungPositionDto position = content.getPosition();
        List<String> found = store.spotsNamed(words).stream()
                .map(spot -> new Near(spot, position == null ? 0 : km(position, spot.lat(), spot.lon())))
                .sorted(Comparator.comparingDouble(Near::km).thenComparing(near -> near.spot().id()))
                .limit(MAX_HITS).map(near -> near.spot().id()).toList();
        Map<String, KnownPlace> named = named(content);
        Set<String> hidden = hidden(content, named);
        Set<String> added = content.getAdditions().stream().map(addition -> named.get(addition.getPlace()))
                .filter(known -> known != null).map(KnownPlace::shownAs).collect(Collectors.toSet());
        Map<String, KnownPlace> places = store.places(found);
        return found.stream().filter(places::containsKey).map(id -> places.get(id).place())
                .map(place -> new UmgebungPlaceHitDto().place(place.id()).name(place.name())
                        .category(UmgebungPlaceHitDto.CategoryEnum.fromValue(place.category().key))
                        .lat(place.lat()).lon(place.lon()).address(place.address()).phone(place.phone())
                        .distance(position == null ? null : metres(position, place.lat(), place.lon()))
                        .added(added.contains(place.id())).hidden(hidden.contains(place.id())))
                .toList();
    }

    /** The additions that do not show what they were made for: another entry does, or the loaded data lack it. */
    List<UmgebungVanishedPlaceDto> vanished(UmgebungModuleContentDto content) {
        Map<String, KnownPlace> named = named(content);
        Map<String, KnownPlace> shown = store.places(named.values().stream().map(KnownPlace::shownAs).toList());
        // the entry that guests see, by the id of the place
        Map<String, String> entries = replaced(content, hidden(content, named));
        List<UmgebungVanishedPlaceDto> vanished = new ArrayList<>();
        for (UmgebungAdditionDto addition : content.getAdditions()) {
            KnownPlace known = named.get(addition.getPlace());
            KnownPlace current = known == null ? null : shown.getOrDefault(known.shownAs(), known);
            String instead = known == null ? null : entries.putIfAbsent(known.shownAs(), addition.getPlace());
            if (current == null || current.gone() || instead != null) {
                vanished.add(new UmgebungVanishedPlaceDto().place(addition.getPlace()).shownInstead(instead)
                        .name(current == null ? null : current.place().name())
                        .address(current == null ? null : current.place().address()));
            }
        }
        return vanished;
    }

    /**
     * Answers {@code 400} when an addition is for a place that another addition or an
     * own place stands for already. Not when that was so before: then new map data
     * made one of two, and {@link #vanished} says so.
     *
     * @param stored what the content is to replace; {@code null} without any
     */
    void requireEachPlaceOnce(UmgebungModuleContentDto content, UmgebungModuleContentDto stored) {
        Map<String, KnownPlace> named = named(content);
        Set<String> replaced = replaced(content, hidden(content, named)).keySet();
        Map<String, Long> times = content.getAdditions().stream().map(addition -> named.get(addition.getPlace()))
                .filter(known -> known != null)
                .collect(Collectors.groupingBy(KnownPlace::shownAs, Collectors.counting()));
        Set<String> before = stored == null ? Set.of()
                : stored.getAdditions().stream().map(UmgebungAdditionDto::getPlace).collect(Collectors.toSet());
        Set<String> replacedBefore = stored == null ? Set.of()
                : replaced(stored, hidden(stored, named(stored))).keySet();
        for (int i = 0; i < content.getAdditions().size(); i++) {
            String place = content.getAdditions().get(i).getPlace();
            if (!named.containsKey(place)) {
                continue;
            }
            String shown = named.get(place).shownAs();
            boolean added = !before.contains(place);
            if (added && times.get(shown) > 1) {
                throw ContentRules.invalid("additions[" + i + "].place is the same place as another one");
            }
            if (replaced.contains(shown) && (added || !replacedBefore.contains(shown))) {
                throw ContentRules.invalid("additions[" + i + "].place is the same place as one of ownPlaces");
            }
        }
    }

    private static double km(UmgebungPositionDto position, double lat, double lon) {
        return MapArea.km(position.getLat(), position.getLon(), lat, lon);
    }

    private static int metres(UmgebungPositionDto position, double lat, double lon) {
        return (int) Math.round(km(position, lat, lon) * 1000);
    }

    private static String version(UmgebungModuleContentDto content, Instant loadedAt) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256")
                    .digest((content + "|" + loadedAt).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash, 0, 8);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
