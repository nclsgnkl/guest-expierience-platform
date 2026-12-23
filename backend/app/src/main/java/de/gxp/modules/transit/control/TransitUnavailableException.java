package de.gxp.modules.transit.control;

/** The timetable service gave no usable answer. */
class TransitUnavailableException extends Exception {

    private static final long serialVersionUID = 1L;

    TransitUnavailableException(String reason) {
        super(reason);
    }
}
