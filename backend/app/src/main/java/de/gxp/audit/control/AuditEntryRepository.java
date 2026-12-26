package de.gxp.audit.control;

import java.time.Instant;
import java.util.List;

import de.gxp.audit.entity.AuditEntry;
import de.gxp.audit.entity.AuditSave;
import io.quarkus.hibernate.orm.panache.PanacheRepository;
import jakarta.enterprise.context.ApplicationScoped;

/**
 * Control (data access) — package-private data access for the audit trail.
 * Insert, page newest-first, and the one deletion that exists: retention.
 * No update path at all.
 */
@ApplicationScoped
class AuditEntryRepository implements PanacheRepository<AuditEntry> {

    /** The rows of one save have all of this in common, because {@code AuditControl} writes them with one time. */
    private static final String ONE_SAVE = " group by e.occurredAt, e.actor, e.address, e.viaProxy, e.action, e.entity,"
            + " e.entityId";

    List<AuditSave> newestFirst(int page, int size) {
        return getEntityManager()
                .createQuery("select new de.gxp.audit.entity.AuditSave(max(e.id), e.occurredAt, e.actor, e.address,"
                        + " e.viaProxy, e.action, e.entity, e.entityId,"
                        + " listagg(e.field, ',') within group (order by e.field))"
                        + " from AuditEntry e" + ONE_SAVE + " order by e.occurredAt desc, max(e.id) desc",
                        AuditSave.class)
                .setFirstResult((int) Math.min(Integer.MAX_VALUE, (long) page * size))
                .setMaxResults(size)
                .getResultList();
    }

    long countSaves() {
        return getEntityManager()
                .createQuery("select count(*) from (select max(e.id) as id from AuditEntry e" + ONE_SAVE + ") s",
                        Long.class)
                .getSingleResult();
    }

    /** The highest id ever allocated, {@code 0} on an empty table — the audit sequence. */
    long maxId() {
        return getEntityManager()
                .createQuery("select coalesce(max(e.id), 0) from AuditEntry e", Long.class)
                .getSingleResult();
    }

    /** Retention (REQ-623): rows that occurred strictly before the cut-off. */
    long deleteOlderThan(Instant cutOff) {
        return delete("occurredAt < ?1", cutOff);
    }
}
