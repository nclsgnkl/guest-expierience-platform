package de.gxp.modules.surroundings.control;

/** A part could not be loaded. The message names neither the address nor the area, and quotes no answer. */
class LoadException extends Exception {

    private static final long serialVersionUID = 1L;

    static final String DOWNLOAD_FAILED = "download-failed";
    static final String INVALID = "invalid";
    static final String TOO_LARGE = "too-large";
    static final String INSUFFICIENT_SPACE = "insufficient-space";
    static final String IMPORT_FAILED = "import-failed";
    static final String INTERRUPTED = "interrupted";

    /** As the state of the part reports it. */
    final String code;

    LoadException(String code, String reason) {
        super(reason);
        this.code = code;
    }

    static LoadException invalid(String reason) {
        return new LoadException(INVALID, reason);
    }
}
