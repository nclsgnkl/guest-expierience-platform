package de.gxp.modulehost.control;

import java.util.Optional;
import java.util.Set;

import com.fasterxml.jackson.core.JsonProcessingException;

import de.gxp.api.model.AssetKind;
import de.gxp.asset.control.AssetControl;
import de.gxp.audit.control.AuditControl;
import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.infrastructure.http.ContentTag;
import de.gxp.modulehost.entity.ModuleContent;
import de.gxp.modulespi.ImageModule;
import de.gxp.modulespi.ModuleContentStore;
import de.gxp.modulespi.SectionModule;
import de.gxp.property.control.PropertyControl;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;

/** Control: the {@link ModuleContentStore} the modules write through. */
@ApplicationScoped
public class ModuleContentControl implements ModuleContentStore {

    private final ModuleContentRepository repository;
    private final ModuleContentCodec codec;
    private final PropertyControl propertyControl;
    private final AssetControl assetControl;
    private final AuditControl auditControl;

    ModuleContentControl(ModuleContentRepository repository, ModuleContentCodec codec,
            PropertyControl propertyControl, AssetControl assetControl, AuditControl auditControl) {
        this.repository = repository;
        this.codec = codec;
        this.propertyControl = propertyControl;
        this.assetControl = assetControl;
        this.auditControl = auditControl;
    }

    @Override
    @Transactional
    public <C> Optional<C> read(SectionModule<C> module) {
        ModuleContent row = repository.findById(module.key());
        if (row == null) {
            return Optional.empty();
        }
        return Optional.of(parsed(module, row).orElseThrow(() -> ApiErrors.conflict("module-content-unreadable",
                "The stored content of '" + module.key() + "' cannot be read — replace it")));
    }

    /** The audit log names the module and the changed properties of its content, never a value. */
    @Override
    @Transactional
    public <C> void write(SectionModule<C> module, C content, String ifMatch) {
        propertyControl.lockProperty();
        ModuleContent stored = repository.findById(module.key());
        C before = stored == null ? null : parsed(module, stored).orElse(null);
        if (stored != null) {
            ContentTag.requireMatch(ifMatch, before);
        }
        Set<Long> images = module instanceof ImageModule<C> withImages ? withImages.images(content) : Set.of();
        assetControl.requireKind(images, AssetKind.PLACE);
        repository.upsert(module.key(), module.schemaVersion(), codec.write(content));
        repository.replaceImages(module.key(), images);
        auditControl.record(AuditControl.ACTION_REPLACE, AuditControl.ENTITY_MODULE_CONTENT, module.key(),
                before == null ? null : AuditControl.changedFields(before, content));
    }

    /** Empty when it cannot be read. */
    private <C> Optional<C> parsed(SectionModule<C> module, ModuleContent row) {
        try {
            return Optional.of(codec.parse(module, row));
        } catch (JsonProcessingException | ModuleContentCodec.SchemaVersionMismatch e) {
            return Optional.empty();
        }
    }
}
