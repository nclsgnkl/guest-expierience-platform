package de.gxp.modules.weather.control;

import static org.junit.jupiter.api.Assertions.assertFalse;

import java.time.Duration;
import java.time.Instant;

import io.quarkus.narayana.jta.QuarkusTransaction;
import jakarta.persistence.EntityManager;

/** What the module's tests share: the background load and the table it fills. */
final class WeatherTables {

    private WeatherTables() {
    }

    static void awaitIdle(ForecastLoader loader) {
        Instant giveUp = Instant.now().plus(Duration.ofSeconds(30));
        while (loader.loading() && Instant.now().isBefore(giveUp)) {
            try {
                Thread.sleep(10);
            } catch (InterruptedException e) {
                throw new IllegalStateException(e);
            }
        }
        assertFalse(loader.loading(), "the load did not end");
    }

    /** Leaves nothing behind for the next test. */
    static void clear(EntityManager entityManager, ForecastLoader loader) {
        awaitIdle(loader);
        loader.forget();
        QuarkusTransaction.requiringNew()
                .run(() -> entityManager.createNativeQuery("delete from weather_forecast").executeUpdate());
    }
}
