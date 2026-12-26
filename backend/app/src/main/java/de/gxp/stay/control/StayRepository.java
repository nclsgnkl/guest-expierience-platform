package de.gxp.stay.control;

import java.time.Instant;
import java.util.List;

import de.gxp.stay.entity.GuestWidgetSettings;
import de.gxp.stay.entity.Stay;
import io.quarkus.hibernate.orm.panache.PanacheRepository;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.persistence.LockModeType;

/**
 * Control (data access) — package-private data access for stays. It lives in
 * {@code .control} rather than beside the entity precisely so it can stay
 * package-private (spec §4).
 */
@ApplicationScoped
class StayRepository implements PanacheRepository<Stay> {

    /** Held until the transaction ends, so that nobody else changes it between reading and writing. */
    Stay locked(Long stayId) {
        return findById(stayId, LockModeType.PESSIMISTIC_WRITE);
    }

    List<Stay> allOrdered() {
        return list("order by checkIn");
    }

    List<Stay> byRoom(long roomId) {
        return list("roomId = ?1 order by checkIn", roomId);
    }

    /**
     * The ACTIVE stay of a room (REQ-419): BOOKED ∧ check-in ≤ now <
     * check-out — the same derivation as everywhere; invariant 5 guarantees
     * at most one row.
     */
    Stay activeOf(long roomId, Instant now) {
        return find("roomId = ?1 and status = 'BOOKED' and checkIn <= ?2 and checkOut > ?2", roomId, now)
                .firstResult();
    }

    /**
     * The same, held until the transaction ends: whoever writes below the stay
     * waits for the one before, and the stay cannot be moved or deleted meanwhile.
     */
    Stay lockActiveOf(long roomId, Instant now) {
        return find("roomId = ?1 and status = 'BOOKED' and checkIn <= ?2 and checkOut > ?2", roomId, now)
                .withLock(LockModeType.PESSIMISTIC_WRITE)
                .firstResult();
    }

    List<GuestWidgetSettings> widgetSettingsOf(long stayId) {
        return getEntityManager()
                .createQuery("select s from GuestWidgetSettings s where s.stayId = :stayId", GuestWidgetSettings.class)
                .setParameter("stayId", stayId).getResultList();
    }

    void persistWidgetSettings(GuestWidgetSettings settings) {
        getEntityManager().persist(settings);
    }

    /**
     * Invariant 5's range check (strict inequalities — adjacent stays pass):
     * non-cancelled stays of the room overlapping [in, out), excluding the
     * stay being updated. Race-free because the caller holds the room-row
     * lock for the whole transaction.
     */
    List<Stay> overlapping(long roomId, Instant checkIn, Instant checkOut, Long selfId) {
        return list("roomId = ?1 and status <> 'CANCELLED' and checkIn < ?2 and checkOut > ?3 and id <> ?4"
                        + " order by checkIn",
                roomId, checkOut, checkIn, selfId == null ? -1L : selfId);
    }
}
