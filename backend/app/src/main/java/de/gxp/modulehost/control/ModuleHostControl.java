package de.gxp.modulehost.control;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import java.util.function.Function;
import java.util.function.Predicate;
import java.util.function.UnaryOperator;
import java.util.regex.Pattern;

import org.jboss.logging.Logger;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

import de.gxp.api.model.GuestWidgetSettings;
import de.gxp.api.model.WidgetFieldDto;
import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.modulehost.entity.ModuleContent;
import de.gxp.modulespi.FileModule;
import de.gxp.modulespi.HomeCard;
import de.gxp.modulespi.HomeModule;
import de.gxp.modulespi.HomeWidget;
import de.gxp.modulespi.ImageModule;
import de.gxp.modulespi.LiveDataModule;
import de.gxp.modulespi.ModuleContext;
import de.gxp.modulespi.ModuleFile;
import de.gxp.modulespi.NightlyModule;
import de.gxp.modulespi.OfferedPlace;
import de.gxp.modulespi.OfferedRoute;
import de.gxp.modulespi.PlacesModule;
import de.gxp.modulespi.RoomPlaces;
import de.gxp.modulespi.SectionModule;
import de.gxp.modulespi.WidgetField;
import de.gxp.modulespi.WidgetModule;
import de.gxp.text.control.TemplateControl;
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
    /** Of a file and of its version: nothing a path could be built from. */
    private static final Pattern FILE_NAME = Pattern.compile("[A-Za-z0-9][A-Za-z0-9._-]{0,99}");

    private final Map<String, SectionModule<?>> modules = new LinkedHashMap<>();
    private final ModuleContentRepository repository;
    private final ModuleContentControl contents;
    private final ModuleContentCodec codec;
    private final ModuleTextControl texts;
    private final ObjectMapper mapper;

    ModuleHostControl(@All List<SectionModule<?>> discovered, ModuleContentRepository repository,
            ModuleContentControl contents, ModuleContentCodec codec, ModuleTextControl texts, ObjectMapper mapper) {
        for (SectionModule<?> module : discovered) {
            if (modules.put(module.key(), module) != null) {
                throw new IllegalStateException("two modules claim the key '" + module.key() + "'");
            }
        }
        this.repository = repository;
        this.contents = contents;
        this.codec = codec;
        this.texts = texts;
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

    /** The keys of all modules. */
    public Set<String> keys() {
        return Set.copyOf(modules.keySet());
    }

    /** The keys of the modules that have something to show, as in {@link #guestViews}. */
    @Transactional
    public Set<String> keysWithContent() {
        return guestViews(modules.keySet(), new ModuleContext(new ModuleContext.Room(0, "", ""), null, List.of(),
                UnaryOperator.identity())).keySet();
    }

    /**
     * The cards the modules offer, by module key; no entry for a module without
     * any. A module that fails loses only its own, an unusable card is left out
     * alone.
     */
    public Map<String, List<HomeCard>> homeCards() {
        return offers("card", module -> module instanceof HomeModule home ? home.cards() : List.of(), HomeCard::key,
                card -> !TemplateControl.missing(card.icon()) && texts.usable(card.title())
                        && texts.usable(card.description()));
    }

    /** The widgets the modules offer, likewise. */
    public Map<String, List<HomeWidget>> homeWidgets() {
        return offers("widget", module -> module instanceof WidgetModule<?> home ? home.widgets() : List.of(),
                HomeWidget::key, widget -> texts.usable(widget.title()));
    }

    private <T> Map<String, List<T>> offers(String kind, Function<SectionModule<?>, List<T>> declared,
            Function<T, String> keyOf, Predicate<T> complete) {
        Map<String, List<T>> offered = new TreeMap<>();
        modules.forEach((module, bean) -> {
            try {
                Set<String> keys = new HashSet<>();
                List<T> usable = new ArrayList<>();
                for (T offer : declared.apply(bean)) {
                    String key = offer == null ? null : keyOf.apply(offer);
                    if (!TemplateControl.missing(key) && complete.test(offer) && keys.add(key)) {
                        usable.add(offer);
                    } else {
                        LOG.warnf("The %s '%s' of module '%s' left out: incomplete, duplicate or an unknown"
                                + " placeholder", kind, key, module);
                    }
                }
                if (!usable.isEmpty()) {
                    offered.put(module, usable);
                }
            } catch (Exception e) {
                LOG.warnf("Module '%s' offers no %ss: %s", module, kind, e.getClass().getName());
            }
        });
        return offered;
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
     *
     * @param active the keys of the sections in the room's menu
     */
    public Optional<Map<String, Object>> liveData(String key, List<String> filter, Set<String> active) {
        return modules.get(key) instanceof LiveDataModule<?> module && active.contains(key)
                ? live(module, byName(filter), offeredBy(active))
                : Optional.empty();
    }

    private RoomPlaces offeredBy(Set<String> active) {
        List<PlacesModule<?>> providers = new ArrayList<>();
        modules.forEach((key, module) -> {
            if (active.contains(key) && module instanceof PlacesModule<?> provider) {
                providers.add(provider);
            }
        });
        return new RoomPlaces() {
            @Override
            public List<OfferedPlace> places() {
                return providers.stream().flatMap(provider -> offered(provider).stream()).toList();
            }

            @Override
            public OfferedRoute route(String placeId, String name) {
                return providers.stream().map(provider -> offered(provider, placeId, name))
                        .flatMap(Optional::stream).findFirst().orElse(null);
            }
        };
    }

    private <C> List<OfferedPlace> offered(PlacesModule<C> provider) {
        try {
            return current(provider, provider::places).orElse(List.of());
        } catch (WebApplicationException failed) {
            return List.of(); // logged where it happened
        }
    }

    private <C> Optional<OfferedRoute> offered(PlacesModule<C> provider, String placeId, String name) {
        try {
            return current(provider, content -> provider.route(content, placeId, name));
        } catch (WebApplicationException failed) {
            return Optional.empty();
        }
    }

    /**
     * One file of the module behind the key; empty unless that module has files, is
     * configured and knows this one. A failing module answers {@code 503}.
     */
    public Optional<ModuleFile> file(String key, String version, String name) {
        return modules.get(key) instanceof FileModule<?> module && FILE_NAME.matcher(version).matches()
                && FILE_NAME.matcher(name).matches() ? file(module, version, name) : Optional.empty();
    }

    /** Whether one of the modules behind the keys shows guests the image. One that fails shows none. */
    public boolean showsImage(Set<String> keys, long assetId) {
        return keys.stream().anyMatch(key -> {
            try {
                return modules.get(key) instanceof ImageModule<?> module && showsImage(module, assetId);
            } catch (WebApplicationException failed) {
                return false; // logged where it happened
            }
        });
    }

    /**
     * The data of one of the widgets in {@link #homeWidgets}; otherwise like
     * {@link #liveData}.
     *
     * @param start the manager's values
     * @param guest the guest's, going first
     */
    public Optional<Map<String, Object>> widgetData(String key, String widget, Map<String, List<String>> start,
            Map<String, List<String>> guest) {
        return modules.get(key) instanceof WidgetModule<?> module
                ? widget(module, widget, start, guest)
                : Optional.empty();
    }

    /**
     * What can be set in the widget and what applies; empty when the module is not
     * configured. A failing module answers {@code 503}.
     */
    public Optional<GuestWidgetSettings> widgetSettings(String key, String widget, Map<String, List<String>> start,
            Map<String, List<String>> guest) {
        return settings(key, widget).map(settings -> new GuestWidgetSettings()
                .fields(settings.toDtos())
                .values(settings.toChooseFrom(start, guest)));
    }

    /** What can be set in the widget right now; nothing when the module is not configured or fails. */
    public List<WidgetFieldDto> widgetFields(String key, String widget) {
        try {
            return settings(key, widget).map(WidgetSettings::toDtos).orElse(List.of());
        } catch (WebApplicationException failed) {
            return List.of(); // logged where it happened
        }
    }

    /**
     * Answers {@code 400} unless the values can be set in the widget.
     *
     * @return {@code false}, with nothing checked, when the module is not configured
     */
    public boolean requireValidSettings(String key, String widget, Map<String, List<String>> values) {
        Optional<WidgetSettings> settings = settings(key, widget);
        settings.ifPresent(present -> present.requireValid(values));
        return settings.isPresent();
    }

    private Optional<WidgetSettings> settings(String key, String widget) {
        return modules.get(key) instanceof WidgetModule<?> module ? settings(module, widget) : Optional.empty();
    }

    private <C> Optional<WidgetSettings> settings(WidgetModule<C> module, String widget) {
        return current(module, content -> settings(module, content, widget));
    }

    private <C> WidgetSettings settings(WidgetModule<C> module, C content, String widget) {
        List<WidgetField> fields = module.widgetFields(content, widget);
        return fields == null ? null : new WidgetSettings(module.key(), fields, texts::complete);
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

    private <C> Optional<Map<String, Object>> live(LiveDataModule<C> module, Map<String, String> filter,
            RoomPlaces places) {
        return current(module, content -> wire(module.liveData(content, filter, places)));
    }

    private <C> Optional<ModuleFile> file(FileModule<C> module, String version, String name) {
        return current(module, content -> module.file(content, version, name));
    }

    private <C> boolean showsImage(ImageModule<C> module, long assetId) {
        return current(module, content -> module.guestImages(content).contains(assetId)).orElse(false);
    }

    private <C> Optional<Map<String, Object>> widget(WidgetModule<C> module, String widget,
            Map<String, List<String>> start, Map<String, List<String>> guest) {
        return current(module, content -> {
            WidgetSettings settings = settings(module, content, widget);
            return settings == null ? null
                    : wire(module.widgetData(content, widget, settings.effective(start, guest)));
        });
    }

    /** @param data {@code null} when the content is not configured */
    private <C, T> Optional<T> current(SectionModule<C> module, Function<C, T> data) {
        try {
            Optional<C> content;
            try {
                content = contents.read(module);
            } catch (WebApplicationException unreadable) {
                // for a guest the same as not configured, like in the guest content
                LOG.warnf("Module '%s' has nothing for guests: its content cannot be read", module.key());
                return Optional.empty();
            }
            return content.map(data);
        } catch (Exception e) {
            // what the module refuses of the guest's filter; it quotes nothing
            if (e instanceof WebApplicationException refused && refused.getResponse().getStatus() == 400) {
                throw refused;
            }
            // caught here, or the server would log a message that may quote the content
            LOG.warnf("Module '%s' gave no data: %s", module.key(), e.getClass().getName());
            throw ApiErrors.serviceUnavailable("module-data-unavailable", "The data is not available right now");
        }
    }

    /** Converted here so that a view that cannot be serialized fails alone, not the whole response. */
    private <C> Map<String, Object> view(SectionModule<C> module, ModuleContent row, ModuleContext context)
            throws Exception {
        return wire(module.guestView(codec.parse(module, row), context));
    }

    private Map<String, Object> wire(Object view) {
        return view == null ? null : mapper.convertValue(view, new TypeReference<Map<String, Object>>() {
        });
    }
}
