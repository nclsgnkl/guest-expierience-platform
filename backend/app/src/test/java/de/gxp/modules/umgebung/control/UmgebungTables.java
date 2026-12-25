package de.gxp.modules.umgebung.control;

import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
import java.time.Instant;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import java.util.function.BooleanSupplier;

import io.quarkus.narayana.jta.QuarkusTransaction;
import jakarta.persistence.EntityManager;

/** What the module's tests share: the background load and the tables it fills. */
final class UmgebungTables {

    private UmgebungTables() {
    }

    /** A run for both parts that nobody asked for. */
    static AreaLoader.Order order(MapArea area) {
        return new AreaLoader.Order(area, EnumSet.allOf(AreaPart.class), false, Set::of);
    }

    static void await(BooleanSupplier condition) {
        Instant giveUp = Instant.now().plus(Duration.ofSeconds(30));
        while (!condition.getAsBoolean() && Instant.now().isBefore(giveUp)) {
            try {
                Thread.sleep(10);
            } catch (InterruptedException e) {
                throw new IllegalStateException(e);
            }
        }
        assertTrue(condition.getAsBoolean(), "waited in vain");
    }

    static void clear(EntityManager entityManager) {
        QuarkusTransaction.requiringNew().run(() -> List.of("umgebung_part", "umgebung_tile", "umgebung_place")
                .forEach(table -> entityManager.createNativeQuery("delete from " + table).executeUpdate()));
    }
}
