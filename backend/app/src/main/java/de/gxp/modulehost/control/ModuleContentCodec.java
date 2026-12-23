package de.gxp.modulehost.control;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;

import de.gxp.modulehost.entity.ModuleContent;
import de.gxp.modulespi.SectionModule;
import jakarta.enterprise.context.ApplicationScoped;

/**
 * Stored JSON to a module's content and back. Parser exceptions can quote the
 * content, so callers log or report their class name only.
 */
@ApplicationScoped
class ModuleContentCodec {

    static class SchemaVersionMismatch extends RuntimeException {
    }

    private final ObjectMapper mapper;

    ModuleContentCodec(ObjectMapper mapper) {
        this.mapper = mapper;
    }

    <C> C parse(SectionModule<C> module, ModuleContent row) throws JsonProcessingException {
        if (row.schemaVersion != module.schemaVersion()) {
            throw new SchemaVersionMismatch();
        }
        return mapper.readValue(row.content, module.contentClass());
    }

    String write(Object content) {
        try {
            return mapper.writeValueAsString(content);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("module content is not serializable: " + e.getClass().getName());
        }
    }
}
