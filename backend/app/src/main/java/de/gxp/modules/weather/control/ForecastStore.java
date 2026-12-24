package de.gxp.modules.weather.control;

import java.time.Instant;
import java.util.List;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

import de.gxp.modules.weather.entity.WeatherForecast;
import io.quarkus.narayana.jta.QuarkusTransaction;
import jakarta.enterprise.context.ApplicationScoped;

/** The last forecast, so that it survives a restart. Every method is its own transaction. */
@ApplicationScoped
class ForecastStore {

    /**
     * @param station   the id it is for, {@code null} when nothing is stored
     * @param issuedAt  of the forecast, {@code null} without one
     * @param checkedAt when the source was last asked, in vain or not
     * @param error     of the last time, {@code null} when it went well
     * @param hours     in order, empty without a forecast
     */
    record State(String station, String etag, Instant issuedAt, Instant checkedAt, String error, List<Hour> hours) {

        static final State NONE = new State(null, null, null, null, null, List.of());

        /** The same forecast after the source was asked again. */
        State checked(String id, Instant at, String code) {
            return new State(id, etag, issuedAt, at, code, hours);
        }
    }

    private static final TypeReference<List<Hour>> HOURS = new TypeReference<>() {
    };

    private final ForecastRepository repository;
    private final ObjectMapper mapper;

    ForecastStore(ForecastRepository repository, ObjectMapper mapper) {
        this.repository = repository;
        this.mapper = mapper;
    }

    State state() {
        WeatherForecast row = QuarkusTransaction.requiringNew().call(repository::find);
        if (row == null) {
            return State.NONE;
        }
        try {
            return new State(row.station, row.etag, row.issuedAt, row.checkedAt, row.error,
                    mapper.readValue(row.hours, HOURS));
        } catch (JsonProcessingException e) {
            return State.NONE; // written by another release: load it again
        }
    }

    /** {@link State#NONE} when what is stored is another station's. */
    State state(String station) {
        State state = state();
        return station.equals(state.station()) ? state : State.NONE;
    }

    void save(State state) {
        WeatherForecast row = new WeatherForecast();
        row.station = state.station();
        row.etag = state.etag();
        row.issuedAt = state.issuedAt();
        row.checkedAt = state.checkedAt();
        row.error = state.error();
        try {
            row.hours = mapper.writeValueAsString(state.hours());
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("hours cannot be written", e);
        }
        QuarkusTransaction.requiringNew().run(() -> repository.replace(row));
    }

    void clear() {
        QuarkusTransaction.requiringNew().run(repository::delete);
    }
}
