package de.gxp.modulehost.control;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import org.jboss.logging.Logger;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.modulehost.entity.ModuleContent;
import de.gxp.modulespi.LiveDataModule;
import de.gxp.modulespi.ModuleContext;
import de.gxp.modulespi.NightlyModule;
import de.gxp.modulespi.SectionModule;
import io.quarkus.arc.All;
import io.quarkus.runtime.Startup;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;
import jakarta.ws.rs.WebApplicationException;

/**
 * Control: knows the modules and builds their guest views and live data. Created at startup
 * so that two modules claiming one key stop the boot.
 */
@ApplicationScoped
@Startup
public class ModuleHostControl {

    private static final Logger LOG = Logger.getLogger(ModuleHostControl.class);

    private final Map<String, SectionModule<?>> modules = new LinkedHashMap<>();
    private final ModuleContentRepository repository;
    private final ModuleContentControl contents;
    private final ModuleContentCodec codec;
    private final ObjectMapper mapper;

    ModuleHostControl(@All List<SectionModule<?>> discovered, ModuleContentRepository repository,
            ModuleContentControl contents, ModuleContentCodec codec, ObjectMapper mapper) {
        for (SectionModule<?> module : discovered) {
            if (modules.put(module.key(), module) != null) {
                throw new IllegalStateException("two modules claim the key '" + module.key() + "'");
            }
        }
        this.repository = repository;
        this.contents = contents;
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

    /** Lets every module with nightly work do it. A failing one does not stop the others. */
    public void runNightly() {
        modules.forEach((key, module) -> {
            if (module instanceof NightlyModule nightly) {
                try {
                    nightly.runNightly();
                } catch (Exception e) {
                    LOG.warnf("Module '%s' failed its nightly work: %s", key, e.getClass().getName());
                }
            }
        });
    }

    /**
     * The live data of the module behind the key; empty unless that module has
     * some and is configured. Not transactional, the module may call out: only
     * reading the content is. A failing module answers {@code 503}, a filter it
     * refuses {@code 400}.
     */
    public Optional<Map<String, Object>> liveData(String key, List<String> filter) {
        return modules.get(key) instanceof LiveDataModule<?> module
                ? live(module, byName(filter))
                : Optional.empty();
    }

    /** The contract bounds number, length and shape of the {@code name:value} entries. */
    private static Map<String, String> byName(List<String> filter) {
        Map<String, String> named = new LinkedHashMap<>();
        for (String entry : filter == null ? List.<String>of() : filter) {
            int colon = entry.indexOf(':');
            if (colon < 1 || named.put(entry.substring(0, colon), entry.substring(colon + 1)) != null) {
                throw ApiErrors.badRequest("validation-failed", "filter needs name:value, each name once");
            }
        }
        return named;
    }

    private <C> Optional<Map<String, Object>> live(LiveDataModule<C> module, Map<String, String> filter) {
        try {
            Optional<C> content;
            try {
                content = contents.read(module);
            } catch (WebApplicationException unreadable) {
                // for a guest the same as not configured, like in the guest content
                LOG.warnf("Module '%s' has no live data: its content cannot be read", module.key());
                return Optional.empty();
            }
            return content.map(stored -> module.liveData(stored, filter)).map(this::wire);
        } catch (Exception e) {
            // what the module refuses of the guest's filter; it quotes nothing
            if (e instanceof WebApplicationException refused && refused.getResponse().getStatus() == 400) {
                throw refused;
            }
            // caught here, or the server would log a message that may quote the content
            LOG.warnf("Module '%s' gave no live data: %s", module.key(), e.getClass().getName());
            throw ApiErrors.serviceUnavailable("module-data-unavailable", "The data is not available right now");
        }
    }

    /** Converted here so that a view that cannot be serialized fails alone, not the whole response. */
    private <C> Map<String, Object> view(SectionModule<C> module, ModuleContent row, ModuleContext context)
            throws Exception {
        Object view = module.guestView(codec.parse(module, row), context);
        return view == null ? null : wire(view);
    }

    private Map<String, Object> wire(Object view) {
        return mapper.convertValue(view, new TypeReference<Map<String, Object>>() {
        });
    }
}
