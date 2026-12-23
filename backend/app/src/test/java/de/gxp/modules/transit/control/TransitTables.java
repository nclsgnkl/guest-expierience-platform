package de.gxp.modules.transit.control;

import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
import java.time.Instant;
import java.util.List;

import io.quarkus.narayana.jta.QuarkusTransaction;
import jakarta.persistence.EntityManager;

/** What the module's tests share: the background load and the tables it fills. */
final class TransitTables {

    private static final List<String> TABLES = List.of("transit_feed", "transit_stop_index", "transit_stop",
            "transit_route", "transit_service", "transit_service_date", "transit_trip", "transit_stop_time");

    private TransitTables() {
    }

    static void awaitIdle(TimetableLoader loader) {
        Instant giveUp = Instant.now().plus(Duration.ofSeconds(30));
        while (loader.loading() && Instant.now().isBefore(giveUp)) {
            try {
                Thread.sleep(20);
            } catch (InterruptedException e) {
                throw new IllegalStateException(e);
            }
        }
        assertTrue(!loader.loading(), "the load did not end");
    }

    static void clear(EntityManager entityManager) {
        QuarkusTransaction.requiringNew().run(() -> TABLES
                .forEach(table -> entityManager.createNativeQuery("delete from " + table).executeUpdate()));
    }
}
