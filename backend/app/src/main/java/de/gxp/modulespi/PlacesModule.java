package de.gxp.modulespi;

import java.util.List;

/**
 * A module that knows places another module may show on its map, and the routes
 * that go through them. The other one gets them as {@link RoomPlaces}.
 */
public interface PlacesModule<C> extends SectionModule<C> {

    /**
     * The places, in their order. Answered from what is at hand: it neither waits
     * for data nor starts loading them.
     */
    List<OfferedPlace> places(C content);

    /**
     * The route of that name through the place, or {@code null} when there is none
     * or it is not at hand.
     *
     * @param placeId untrusted, as is the name
     */
    OfferedRoute route(C content, String placeId, String name);
}
