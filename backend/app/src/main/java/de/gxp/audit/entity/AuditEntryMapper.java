package de.gxp.audit.entity;

import java.time.ZoneOffset;
import java.util.List;
import java.util.stream.Stream;

import de.gxp.api.model.AuditEntryDto;

/**
 * Hand-written mapper (spec §4) — static, no mapping framework. Public only
 * because {@code de.gxp.audit.control} invokes it; a {@code de.gxp.audit}
 * internal.
 */
public final class AuditEntryMapper {

    private AuditEntryMapper() {
    }

    public static AuditEntryDto toDto(AuditSave save) {
        return new AuditEntryDto()
                .id(save.id())
                .occurredAt(save.occurredAt().atOffset(ZoneOffset.UTC))
                .actor(save.actor())
                .address(save.address())
                .viaProxy(save.viaProxy())
                .action(save.action())
                .entity(save.entity())
                .entityId(save.entityId())
                .fields(save.fields() == null ? List.of() : Stream.of(save.fields().split(",")).sorted().toList());
    }
}
