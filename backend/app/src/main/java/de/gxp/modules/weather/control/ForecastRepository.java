package de.gxp.modules.weather.control;

import de.gxp.modules.weather.entity.WeatherForecast;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.persistence.EntityManager;

/** Data access for {@code weather_forecast}. */
@ApplicationScoped
class ForecastRepository {

    private final EntityManager entityManager;

    ForecastRepository(EntityManager entityManager) {
        this.entityManager = entityManager;
    }

    /** {@code null} when nothing is stored. */
    WeatherForecast find() {
        return entityManager.find(WeatherForecast.class, WeatherForecast.ID);
    }

    void replace(WeatherForecast row) {
        entityManager.createNativeQuery("insert into weather_forecast"
                + " (id, station, etag, issued_at, checked_at, error, hours)"
                + " values (:id, :station, cast(:etag as text), cast(:issuedAt as timestamptz), :checkedAt,"
                + " cast(:error as text), cast(:hours as jsonb))"
                + " on conflict (id) do update set station = excluded.station, etag = excluded.etag,"
                + " issued_at = excluded.issued_at, checked_at = excluded.checked_at, error = excluded.error,"
                + " hours = excluded.hours")
                .setParameter("id", row.id)
                .setParameter("station", row.station)
                .setParameter("etag", row.etag)
                .setParameter("issuedAt", row.issuedAt)
                .setParameter("checkedAt", row.checkedAt)
                .setParameter("error", row.error)
                .setParameter("hours", row.hours)
                .executeUpdate();
    }

    void delete() {
        entityManager.createNativeQuery("delete from weather_forecast").executeUpdate();
    }
}
