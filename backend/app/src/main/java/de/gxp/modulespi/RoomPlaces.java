package de.gxp.modulespi;

import java.util.List;

/** What the modules that are active in the room offer for a map; one that fails is left out alone. */
public interface RoomPlaces {

    List<OfferedPlace> places();

    /** {@code null} when none of the modules knows that route through the place right now. */
    OfferedRoute route(String placeId, String name);
}
