package de.gxp.modules.transit.control;

/** The source gave no feed. The message never names the address or quotes the answer. */
class FeedException extends Exception {

    private static final long serialVersionUID = 1L;

    /** As the timetable status reports it. */
    final String code;

    FeedException(String code, String reason) {
        super(reason);
        this.code = code;
    }
}
