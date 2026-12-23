package de.gxp.modulehost.control;

import java.util.Optional;

import com.fasterxml.jackson.core.JsonProcessingException;

import de.gxp.audit.control.AuditControl;
import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.modulehost.entity.ModuleContent;
import de.gxp.modulespi.ModuleContentStore;
import de.gxp.modulespi.SectionModule;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;

/** Control: the {@link ModuleContentStore} the modules write through. */
@ApplicationScoped
public class ModuleContentControl implements ModuleContentStore {

    private final ModuleContentRepository repository;
    private final ModuleContentCodec codec;
    private final AuditControl auditControl;

    ModuleContentControl(ModuleContentRepository repository, ModuleContentCodec codec, AuditControl auditControl) {
        this.repository = repository;
        this.codec = codec;
        this.auditControl = auditControl;
    }

    @Override
    @Transactional
    public <C> Optional<C> read(SectionModule<C> module) {
        ModuleContent row = repository.findById(module.key());
        if (row == null) {
            return Optional.empty();
        }
        try {
            return Optional.of(codec.parse(module, row));
        } catch (JsonProcessingException | ModuleContentCodec.SchemaVersionMismatch e) {
            throw ApiErrors.conflict("module-content-unreadable",
                    "The stored content of '" + module.key() + "' cannot be read — replace it");
        }
    }

    /** The audit row names the module only, never content. */
    @Override
    @Transactional
    public <C> void write(SectionModule<C> module, C content) {
        repository.upsert(module.key(), module.schemaVersion(), codec.write(content));
        auditControl.record(AuditControl.ACTION_REPLACE, AuditControl.ENTITY_MODULE_CONTENT, module.key(), null);
    }
}
