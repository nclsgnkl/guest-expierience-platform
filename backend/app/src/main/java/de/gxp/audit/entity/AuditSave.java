package de.gxp.audit.entity;

import java.time.Instant;

/** The rows of one save as one; {@code fields} are their field names joined by commas, null without any. */
public record AuditSave(long id, Instant occurredAt, String actor, String address, boolean viaProxy, String action,
        String entity, String entityId, String fields) {
}
