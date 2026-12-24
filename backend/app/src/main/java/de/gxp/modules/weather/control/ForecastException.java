package de.gxp.modules.weather.control;

import java.io.IOException;

/** Why a forecast was not loaded; the code is stored, the message may be logged and quotes nothing. */
final class ForecastException extends IOException {

    final String code;

    ForecastException(String code, String message) {
        super(message);
        this.code = code;
    }
}
