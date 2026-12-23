package de.gxp.modules.transit.control;

import java.io.IOException;

/** A feed that cannot be used. The message never quotes the feed. */
class GtfsException extends IOException {

    private static final long serialVersionUID = 1L;

    GtfsException(String reason) {
        super(reason);
    }
}
