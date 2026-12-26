package de.gxp.device.control;

import java.time.Instant;
import java.util.List;

import de.gxp.device.entity.Device;
import io.quarkus.hibernate.orm.panache.PanacheRepository;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.persistence.LockModeType;

/**
 * Control (data access) — package-private data access for paired devices. It
 * lives in {@code .control} rather than beside the entity precisely so it can
 * stay package-private (spec §4).
 */
@ApplicationScoped
class DeviceRepository implements PanacheRepository<Device> {

    /** One indexed lookup by the UNIQUE token hash — every request's cost. */
    Device byTokenHash(String tokenHash) {
        return find("tokenHash", tokenHash).firstResult();
    }

    /** Held until the transaction ends, so that nobody else changes it between reading and writing. */
    Device locked(Long deviceId) {
        return findById(deviceId, LockModeType.PESSIMISTIC_WRITE);
    }

    /**
     * Writes only this column. Saving the whole row, read a moment ago, would undo a
     * revocation of the same moment.
     */
    void reported(Long deviceId, Instant at) {
        update("lastSeenAt = ?1 where id = ?2", at, deviceId);
    }

    List<Device> allOrdered() {
        return list("order by id");
    }

    /**
     * The listed room codes, keyed lookup for the DTOs. Deliberately a native
     * query on the room TABLE — the Room entity belongs to {@code de.gxp.room}
     * and injecting {@code RoomControl} for a code read would put an
     * admin-annotated call into the unauthenticated claim path (deviation-5
     * precedent from domain-config).
     */
    String roomCodeOf(long roomId) {
        @SuppressWarnings("unchecked")
        List<String> codes = getEntityManager()
                .createNativeQuery("select code from room where id = :id")
                .setParameter("id", roomId).getResultList();
        return codes.isEmpty() ? null : codes.get(0);
    }
}
