package de.gxp.factoryreset.control;

import java.time.Instant;

import de.gxp.factoryreset.entity.FactoryResetRequest;
import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;

@ApplicationScoped
class FactoryResetRepository implements PanacheRepositoryBase<FactoryResetRequest, Short> {

    /** {@code null} when none is requested and none has failed. */
    FactoryResetRequest theRow() {
        return findById(FactoryResetRequest.ID);
    }

    void replace(long userId, String address) {
        FactoryResetRequest row = theRow();
        boolean isNew = row == null;
        if (isNew) {
            row = new FactoryResetRequest();
        }
        row.state = FactoryResetRequest.REQUESTED;
        row.userId = userId;
        row.address = address;
        row.requestedAt = Instant.now();
        row.attempts = 0;
        if (isNew) {
            persist(row);
        }
    }

    void markFailed() {
        update("state = ?1 where state = ?2", FactoryResetRequest.FAILED, FactoryResetRequest.REQUESTED);
    }
}
