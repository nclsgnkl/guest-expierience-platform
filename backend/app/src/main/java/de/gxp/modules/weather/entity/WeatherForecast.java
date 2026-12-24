package de.gxp.modules.weather.entity;

import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/**
 * The stored forecast; there is at most one row. Read only as an entity: the
 * {@code jsonb} column is written natively by the repository.
 */
@Entity
@Table(name = "weather_forecast")
public class WeatherForecast {

    public static final short ID = 1;

    @Id
    public short id = ID;

    @Column(nullable = false)
    public String station;

    public String etag;

    @Column(name = "issued_at")
    public Instant issuedAt;

    @Column(name = "checked_at", nullable = false)
    public Instant checkedAt;

    public String error;

    // the type is named so that the dev-mode schema validation does not expect varchar
    @Column(nullable = false, columnDefinition = "jsonb")
    public String hours;
}
