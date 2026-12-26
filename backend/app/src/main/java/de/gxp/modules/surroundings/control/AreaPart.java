package de.gxp.modules.surroundings.control;

/** What the box loads around the property. The parts succeed and fail independently of each other. */
enum AreaPart {
    MAP("map"),
    PLACES("places");

    /** As stored. */
    final String key;

    AreaPart(String key) {
        this.key = key;
    }
}
