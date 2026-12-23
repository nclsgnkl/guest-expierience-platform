package de.gxp.modulehost.control;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.jboss.logging.Logger;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

import de.gxp.modulehost.entity.ModuleContent;
import de.gxp.modulespi.ModuleContext;
import de.gxp.modulespi.SectionModule;
import io.quarkus.arc.All;
import io.quarkus.runtime.Startup;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;

/**
 * Control: knows the modules and builds their guest views. Created at startup
 * so that two modules claiming one key stop the boot.
 */
@ApplicationScoped
@Startup
public class ModuleHostControl {

    private static final Logger LOG = Logger.getLogger(ModuleHostControl.class);

    private final Map<String, SectionModule<?>> modules = new LinkedHashMap<>();
    private final ModuleContentRepository repository;
    private final ModuleContentCodec codec;
    private final ObjectMapper mapper;

    ModuleHostControl(@All List<SectionModule<?>> discovered, ModuleContentRepository repository,
            ModuleContentCodec codec, ObjectMapper mapper) {
        for (SectionModule<?> module : discovered) {
            if (modules.put(module.key(), module) != null) {
                throw new IllegalStateException("two modules claim the key '" + module.key() + "'");
            }
        }
        this.repository = repository;
        this.codec = codec;
        this.mapper = mapper;
    }

    /**
     * The guest view per key, for the given menu keys that have a module with
     * something to show. A failing module is left out; the others are served.
     */
    @Transactional
    public Map<String, Map<String, Object>> guestViews(Set<String> menuKeys, ModuleContext context) {
        Map<String, Map<String, Object>> views = new LinkedHashMap<>();
        for (ModuleContent row : repository.listAll()) {
            SectionModule<?> module = modules.get(row.menuItemKey);
            if (module == null || !menuKeys.contains(row.menuItemKey)) {
                continue;
            }
            try {
                Map<String, Object> view = view(module, row, context);
                if (view != null) {
                    views.put(row.menuItemKey, view);
                }
            } catch (Exception e) {
                // key and class only: the message may quote the content
                LOG.warnf("Module '%s' left out of the guest content: %s", row.menuItemKey, e.getClass().getName());
            }
        }
        return views;
    }

    /** Converted here so that a view that cannot be serialized fails alone, not the whole response. */
    private <C> Map<String, Object> view(SectionModule<C> module, ModuleContent row, ModuleContext context)
            throws Exception {
        Object view = module.guestView(codec.parse(module, row), context);
        return view == null ? null : mapper.convertValue(view, new TypeReference<Map<String, Object>>() {
        });
    }
}
