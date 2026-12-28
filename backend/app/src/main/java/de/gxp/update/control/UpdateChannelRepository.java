package de.gxp.update.control;

import java.time.Instant;

import de.gxp.update.entity.UpdateChannel;
import io.quarkus.hibernate.orm.panache.PanacheRepository;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.persistence.LockModeType;

/**
 * Control (data access) — package-private, the only JPA access of the
 * feature. Single-row table: the migrations seed exactly one row
 * with {@code id = 1}.
 */
@ApplicationScoped
class UpdateChannelRepository implements PanacheRepository<UpdateChannel> {

    UpdateChannel theRow() {
        return findAll().singleResult();
    }

    /**
     * For every change, and before the row is read otherwise in that transaction. All columns are written back, so
     * without the lock a check that ends while a manager saves would restore the old settings.
     */
    UpdateChannel theRowToChange() {
        return findAll().withLock(LockModeType.PESSIMISTIC_WRITE).singleResult();
    }

    void clearManualRequest(Instant requestedAt) {
        update("manualRequestedVersion = null, manualRequestedAt = null where manualRequestedAt = ?1", requestedAt);
    }
}
