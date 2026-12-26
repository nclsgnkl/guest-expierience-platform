package de.gxp.menu.control;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.infrastructure.http.ContentTag;
import de.gxp.api.model.ActionCardDto;
import de.gxp.api.model.ApiErrorDetail;
import de.gxp.api.model.GuestMenuItem;
import de.gxp.api.model.HomeCatalogueDto;
import de.gxp.api.model.MenuItemConfigEntryDto;
import de.gxp.api.model.MenuItemDefinitionDto;
import de.gxp.api.model.MenuItemUseDto;
import de.gxp.api.model.RoomCardsDto;
import de.gxp.api.model.RoomOverridesDto;
import de.gxp.api.model.RoomWidgetsDto;
import de.gxp.api.model.SectionContent;
import de.gxp.api.model.WidgetConfigDto;
import de.gxp.audit.control.AuditControl;
import de.gxp.menu.entity.MenuItemConfig;
import de.gxp.menu.entity.MenuItemConfigTranslation;
import de.gxp.menu.entity.MenuItemDefinition;
import de.gxp.menu.entity.MenuItemDefinitionTranslation;
import de.gxp.menu.entity.MenuMapper;
import de.gxp.modulehost.control.ModuleHostControl;
import de.gxp.modulespi.HomeCard;
import de.gxp.modulespi.HomeWidget;
import de.gxp.property.control.PropertyControl;
import de.gxp.room.control.RoomControl;
import de.gxp.text.control.TemplateControl;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;

/**
 * Control — menu catalogue reads, config CRUD, the cards and widgets chosen for
 * the home screen and the §5 invariants 1–3. One Control on purpose: config,
 * cards and widgets are a single consistency unit; several Controls would
 * inject each other circularly.
 *
 * <p>Scope convention: {@code roomId == null} is the property scope.
 * Menu resolution is the CEILING rule (design amendment 2026-08-19): the
 * property is the global ceiling — a room can only offer what the property
 * offers; room overrides are pure opt-outs. Cards and widgets resolve
 * WHOLESALE: a room with ≥1 rows replaces the property set, and so does one that
 * is said to show none ({@link #follows}).
 */
@ApplicationScoped
public class MenuControl {

    /**
     * Catalogue keys a manager cannot remove or re-order (REQ-948, owner
     * decision 2026-08-27). {@code home} is the kiosk's landing screen and
     * the target every stranded-card rule falls back to; a property that had
     * disabled it served a guest device a 404 it could not recover from.
     * Mandatory means three things together, and all three are needed:
     * resolution ignores any config row for the key ({@link #enabled}), its
     * resolved sort index is pinned to {@link #MANDATORY_SORT_INDEX}, and
     * {@link #validateConfigEntries} refuses to store such a row at either
     * scope. So a row written before this release is INERT rather than a
     * trap, and no new one can be created — an unreachable error case beats a
     * handled one.
     */
    public static final Set<String> MANDATORY_KEYS = Set.of("home");

    /** A mandatory item resolves first, whatever any scope's row says (REQ-948). */
    private static final int MANDATORY_SORT_INDEX = 0;

    private static final int MAX_CARDS_PER_SCOPE = 4;

    private static final String CARD = "card";
    private static final String WIDGET = "widget";

    /**
     * A card or widget as one scope chose it.
     *
     * @param id {@code null} until it is stored
     */
    private record Chosen(String kind, Long id, String module, String key) {

        String name() {
            return module + "/" + key;
        }

        String label() {
            return (CARD.equals(kind) ? "Card '" : "Widget '") + name() + "'";
        }
    }

    private final MenuRepository repository;
    private final RoomControl roomControl;
    private final PropertyControl propertyControl;
    private final ModuleHostControl moduleHostControl;
    private final AuditControl auditControl;

    MenuControl(MenuRepository repository, RoomControl roomControl, PropertyControl propertyControl,
            ModuleHostControl moduleHostControl, AuditControl auditControl) {
        this.repository = repository;
        this.roomControl = roomControl;
        this.propertyControl = propertyControl;
        this.moduleHostControl = moduleHostControl;
        this.auditControl = auditControl;
    }

    /** The audit entity id of a scope: {@code property} or the room id (design A4). */
    private static String scopeId(Long roomId) {
        return roomId == null ? AuditControl.PROPERTY_SCOPE : String.valueOf(roomId);
    }

    // ------------------------------------------------------------ catalogue

    @Transactional
    public List<MenuItemDefinitionDto> getCatalogue() {
        List<MenuItemDefinitionTranslation> translations = repository.definitionTranslations();
        Set<String> withModule = moduleHostControl.keys();
        Set<String> withContent = moduleHostControl.keysWithContent();
        Map<String, List<MenuItemUseDto>> uses = new HashMap<>();
        repository.allCards().forEach(card -> uses.computeIfAbsent(card.moduleKey, key -> new ArrayList<>())
                .add(MenuMapper.toUse(card)));
        repository.allWidgets().forEach(widget -> uses.computeIfAbsent(widget.moduleKey, key -> new ArrayList<>())
                .add(MenuMapper.toUse(widget)));
        return repository.catalogue().stream()
                .map(definition -> {
                    boolean mandatory = MANDATORY_KEYS.contains(definition.key);
                    SectionContent content = mandatory || withContent.contains(definition.key)
                            ? SectionContent.PRESENT
                            : withModule.contains(definition.key) ? SectionContent.MISSING : SectionContent.PLACEHOLDER;
                    return MenuMapper.toDto(definition, translations, mandatory, content,
                            uses.getOrDefault(definition.key, List.of()));
                })
                .toList();
    }

    /** What the modules offer for the home screen, whether or not their sections are enabled. */
    public HomeCatalogueDto getHomeCatalogue() {
        HomeCatalogueDto catalogue = new HomeCatalogueDto();
        moduleHostControl.homeCards().forEach((module, cards) -> cards
                .forEach(card -> catalogue.addCardsItem(MenuMapper.toDto(module, card))));
        moduleHostControl.homeWidgets().forEach((module, widgets) -> widgets
                .forEach(widget -> catalogue.addWidgetsItem(MenuMapper.toDto(module, widget,
                        moduleHostControl.widgetFields(module, widget.key())))));
        return catalogue;
    }

    // ---------------------------------------------------------- menu config

    @Transactional
    public List<MenuItemConfigEntryDto> getConfig(Long roomId) {
        if (roomId != null) {
            roomControl.requireExists(roomId);
        }
        return configDtos(roomId);
    }

    /**
     * Replaces the scope's override entries atomically, then validates
     * invariant 3 against every affected scope INSIDE the same transaction —
     * any stranded card or widget rolls the whole change back.
     */
    @Transactional
    public List<MenuItemConfigEntryDto> putConfig(Long roomId, List<MenuItemConfigEntryDto> entries,
            String ifMatch) {
        if (roomId != null) {
            roomControl.requireExists(roomId);
        }
        propertyControl.lockProperty();
        ContentTag.requireMatch(ifMatch, configDtos(roomId));
        validateConfigEntries(roomId, entries);
        repository.deleteConfigsOf(roomId);
        for (MenuItemConfigEntryDto entry : entries) {
            repository.persistConfig(MenuMapper.toEntity(entry, roomId), MenuMapper.toTranslations(entry));
        }
        // recorded BEFORE the invariant checks below: a 409 rolls the row back with the change (REQ-624)
        auditControl.record(AuditControl.ACTION_REPLACE, AuditControl.ENTITY_MENU_CONFIG, scopeId(roomId), null);
        // affected scopes (design's pinned algorithm): property change hits
        // the property scope and every room that may inherit it
        List<Long> affectedScopes = new ArrayList<>();
        if (roomId == null) {
            affectedScopes.add(null);
            affectedScopes.addAll(roomControl.allRoomIds());
        } else {
            affectedScopes.add(roomId);
        }
        List<ApiErrorDetail> offenders = new ArrayList<>();
        Set<Chosen> reported = new HashSet<>();
        List<MenuItemConfig> propertyConfigs = repository.configsOf(null);
        for (Long scope : affectedScopes) {
            List<MenuItemConfig> roomConfigs = roomConfigs(scope);
            collectStranded(scope, CARD, this::cards, propertyConfigs, roomConfigs, offenders, reported);
            collectStranded(scope, WIDGET, this::widgets, propertyConfigs, roomConfigs, offenders, reported);
        }
        if (!offenders.isEmpty()) {
            throw ApiErrors.conflict("menu-item-on-home-screen",
                    "Disabling would leave cards or widgets of a disabled menu item on the home screen"
                            + " — nothing was changed",
                    offenders);
        }
        // ceiling amendment rule 3: a property-level disable is blocked while
        // rooms still carry an explicit "enabled" override for the item — the
        // manager clears those on confirm and retries
        if (roomId == null) {
            List<ApiErrorDetail> dependentRooms = new ArrayList<>();
            for (MenuItemConfigEntryDto entry : entries) {
                if (Boolean.FALSE.equals(entry.getEnabled())) {
                    for (MenuItemConfig roomRow : repository.roomEnableRowsOf(entry.getMenuItemKey())) {
                        dependentRooms.add(new ApiErrorDetail(
                                "Room " + roomRow.roomId + " explicitly enables '" + entry.getMenuItemKey()
                                        + "' — the property-level disable removes it there too")
                                .scope(scopeName(roomRow.roomId))
                                .reference(entry.getMenuItemKey()));
                    }
                }
            }
            if (!dependentRooms.isEmpty()) {
                throw ApiErrors.conflict("menu-item-enabled-by-rooms",
                        "Disabling would override explicit room-level enables — nothing was changed; "
                                + "clear the room overrides first",
                        dependentRooms);
            }
        }
        return configDtos(roomId);
    }

    // ---------------------------------------------------------- action cards

    /** The scope's OWN rows — a room answers its own set, possibly empty. */
    @Transactional
    public List<ActionCardDto> getCards(Long roomId) {
        if (roomId != null) {
            roomControl.requireExists(roomId);
        }
        return cardDtos(roomId);
    }

    @Transactional
    public List<ActionCardDto> putCards(Long roomId, List<ActionCardDto> cards, String ifMatch) {
        if (roomId != null) {
            roomControl.requireExists(roomId);
        }
        propertyControl.lockProperty();
        ContentTag.requireMatch(ifMatch, cardDtos(roomId));
        requireNoNull(cards);
        validateCards(roomId, cards);
        storeCards(roomId, cards, false);
        auditControl.record(AuditControl.ACTION_REPLACE, AuditControl.ENTITY_ACTION_CARDS, scopeId(roomId), null);
        requireActiveWhereInherited(roomId, CARD, this::cards);
        return cardDtos(roomId);
    }

    @Transactional
    public RoomCardsDto getOwnCards(Long roomId) {
        roomControl.requireExists(roomId);
        return ownCards(roomId);
    }

    /** Unlike {@link #putCards} it tells apart a room without cards and one that shows the property's. */
    @Transactional
    public RoomCardsDto putOwnCards(Long roomId, RoomCardsDto choice, String ifMatch) {
        roomControl.requireExists(roomId);
        propertyControl.lockProperty();
        ContentTag.requireMatch(ifMatch, ownCards(roomId));
        List<ActionCardDto> cards = choice.getOwn() == null ? List.of() : choice.getOwn();
        requireNoNull(cards);
        validateCards(roomId, cards);
        storeCards(roomId, cards, choice.getOwn() != null && cards.isEmpty());
        auditControl.record(AuditControl.ACTION_REPLACE, AuditControl.ENTITY_ACTION_CARDS, scopeId(roomId), null);
        requireActiveWhereInherited(roomId, CARD, this::cards);
        return ownCards(roomId);
    }

    // -------------------------------------------------------------- widgets

    /** The scope's OWN rows — a room answers its own set, possibly empty. */
    @Transactional
    public List<WidgetConfigDto> getWidgets(Long roomId) {
        if (roomId != null) {
            roomControl.requireExists(roomId);
        }
        return widgetDtos(roomId);
    }

    @Transactional
    public List<WidgetConfigDto> putWidgets(Long roomId, List<WidgetConfigDto> widgets, String ifMatch) {
        if (roomId != null) {
            roomControl.requireExists(roomId);
        }
        propertyControl.lockProperty();
        List<WidgetConfigDto> stored = widgetDtos(roomId);
        ContentTag.requireMatch(ifMatch, stored);
        requireNoNull(widgets);
        validateWidgets(roomId, widgets, stored);
        storeWidgets(roomId, widgets, false);
        auditControl.record(AuditControl.ACTION_REPLACE, AuditControl.ENTITY_WIDGETS, scopeId(roomId), null);
        requireActiveWhereInherited(roomId, WIDGET, this::widgets);
        return widgetDtos(roomId);
    }

    @Transactional
    public RoomWidgetsDto getOwnWidgets(Long roomId) {
        roomControl.requireExists(roomId);
        return ownWidgets(roomId);
    }

    /** Unlike {@link #putWidgets} it tells apart a room without widgets and one that shows the property's. */
    @Transactional
    public RoomWidgetsDto putOwnWidgets(Long roomId, RoomWidgetsDto choice, String ifMatch) {
        roomControl.requireExists(roomId);
        propertyControl.lockProperty();
        ContentTag.requireMatch(ifMatch, ownWidgets(roomId));
        List<WidgetConfigDto> widgets = choice.getOwn() == null ? List.of() : choice.getOwn();
        requireNoNull(widgets);
        validateWidgets(roomId, widgets, widgetDtos(roomId));
        storeWidgets(roomId, widgets, choice.getOwn() != null && widgets.isEmpty());
        auditControl.record(AuditControl.ACTION_REPLACE, AuditControl.ENTITY_WIDGETS, scopeId(roomId), null);
        requireActiveWhereInherited(roomId, WIDGET, this::widgets);
        return ownWidgets(roomId);
    }

    /** One entry for each room that has set something for itself. */
    @Transactional
    public List<RoomOverridesDto> getRoomOverrides() {
        return roomControl.allRoomIds().stream()
                .map(roomId -> new RoomOverridesDto().roomId(roomId).menu(configDtos(roomId))
                        .cards(ownCards(roomId).getOwn()).widgets(ownWidgets(roomId).getOwn()))
                .filter(room -> !room.getMenu().isEmpty() || room.getCards() != null || room.getWidgets() != null)
                .toList();
    }

    // ------------------------------------------------------------ guest reads

    /** The keys of {@link #guestResolvedMenu} alone, for requests that come by the dozen. */
    @Transactional
    public Set<String> guestActiveKeys(long roomId) {
        List<MenuItemConfig> propertyConfigs = repository.configsOf(null);
        List<MenuItemConfig> roomConfigs = repository.configsOf(roomId);
        return repository.catalogue().stream().map(definition -> definition.key)
                .filter(key -> enabled(propertyConfigs, roomConfigs, key))
                .collect(Collectors.toSet());
    }

    /**
     * Guest-read resolution: the room's resolved menu. Resolved-ENABLED items only —
     * through {@link #enabled}, THE ceiling implementation, never
     * re-implemented; icon/sort/label resolve per-field room → property →
     * catalogue (labels per language, so every offered language always
     * resolves — the catalogue carries them all); ordered by resolved sort
     * index; the route comes from the catalogue. Not HTTP-mapped,
     * {@code GuestControl} composes it.
     */
    @Transactional
    public List<GuestMenuItem> guestResolvedMenu(long roomId, List<String> languages) {
        List<MenuItemConfig> propertyConfigs = repository.configsOf(null);
        List<MenuItemConfig> roomConfigs = repository.configsOf(roomId);
        List<MenuItemConfigTranslation> propertyLabels = repository
                .configTranslationsOf(propertyConfigs.stream().map(c -> c.id).toList());
        List<MenuItemConfigTranslation> roomLabels = repository
                .configTranslationsOf(roomConfigs.stream().map(c -> c.id).toList());
        List<MenuItemDefinitionTranslation> catalogueLabels = repository.definitionTranslations();
        List<GuestMenuItem> items = new ArrayList<>();
        for (MenuItemDefinition definition : repository.catalogue()) {
            if (!enabled(propertyConfigs, roomConfigs, definition.key)) {
                continue;
            }
            MenuItemConfig roomConfig = configOf(roomConfigs, definition.key);
            MenuItemConfig propertyConfig = configOf(propertyConfigs, definition.key);
            Map<String, String> label = new java.util.LinkedHashMap<>();
            for (String language : languages) {
                String resolved = firstNonNull(
                        configLabelOf(roomLabels, roomConfig, language),
                        configLabelOf(propertyLabels, propertyConfig, language),
                        catalogueLabels.stream()
                                .filter(t -> t.key.equals(definition.key) && t.language.equals(language))
                                .map(t -> t.label).findFirst().orElse(null));
                if (resolved != null) {
                    label.put(language, resolved);
                }
            }
            items.add(new GuestMenuItem()
                    .key(definition.key)
                    .label(label)
                    .icon(firstNonNull(roomConfig == null ? null : roomConfig.iconOverride,
                            propertyConfig == null ? null : propertyConfig.iconOverride,
                            definition.defaultIcon))
                    .route(definition.route)
                    .sortIndex(MANDATORY_KEYS.contains(definition.key)
                            ? MANDATORY_SORT_INDEX
                            : firstNonNull(roomConfig == null ? null : roomConfig.sortIndex,
                                    propertyConfig == null ? null : propertyConfig.sortIndex,
                                    definition.defaultSortIndex)));
        }
        items.sort(java.util.Comparator.comparing(GuestMenuItem::getSortIndex));
        return items;
    }

    /**
     * Guest-read: the card set the room RESOLVES to — its own, possibly none,
     * else the property's. {@code GuestControl} adds what the modules say about
     * them. Not HTTP-mapped.
     */
    @Transactional
    public List<ActionCardDto> guestResolvedCards(long roomId) {
        List<ActionCardDto> own = ownCards(roomId).getOwn();
        return own == null ? cardDtos(null) : own;
    }

    /** The same for the widgets. */
    @Transactional
    public List<WidgetConfigDto> guestResolvedWidgets(long roomId) {
        List<WidgetConfigDto> own = ownWidgets(roomId).getOwn();
        return own == null ? widgetDtos(null) : own;
    }

    private static MenuItemConfig configOf(List<MenuItemConfig> configs, String menuItemKey) {
        return configs.stream().filter(config -> config.menuItemKey.equals(menuItemKey)).findFirst().orElse(null);
    }

    private static String configLabelOf(List<MenuItemConfigTranslation> labels, MenuItemConfig config,
            String language) {
        if (config == null) {
            return null;
        }
        return labels.stream()
                .filter(t -> t.configId.equals(config.id) && t.language.equals(language))
                .map(t -> t.label).filter(label -> !TemplateControl.missing(label)).findFirst().orElse(null);
    }

    @SafeVarargs
    private static <T> T firstNonNull(T... values) {
        for (T value : values) {
            if (value != null) {
                return value;
            }
        }
        return null;
    }

    // ------------------------------------------------------------ internals

    private List<MenuItemConfigEntryDto> configDtos(Long roomId) {
        List<MenuItemConfig> configs = repository.configsOf(roomId);
        List<MenuItemConfigTranslation> translations = repository
                .configTranslationsOf(configs.stream().map(c -> c.id).toList());
        return configs.stream().map(config -> MenuMapper.toDto(config, translations)).toList();
    }

    private List<ActionCardDto> cardDtos(Long roomId) {
        return repository.cardsOf(roomId).stream().map(MenuMapper::toDto).toList();
    }

    private List<WidgetConfigDto> widgetDtos(Long roomId) {
        return repository.widgetsOf(roomId).stream().map(MenuMapper::toDto).toList();
    }

    private RoomCardsDto ownCards(Long roomId) {
        List<ActionCardDto> cards = cardDtos(roomId);
        return new RoomCardsDto().own(follows(roomId, CARD, cards) ? null : cards);
    }

    private RoomWidgetsDto ownWidgets(Long roomId) {
        List<WidgetConfigDto> widgets = widgetDtos(roomId);
        return new RoomWidgetsDto().own(follows(roomId, WIDGET, widgets) ? null : widgets);
    }

    /** Whether a room shows the property's cards or widgets, given its own ones. */
    private boolean follows(Long roomId, String kind, List<?> own) {
        return own.isEmpty() && !repository.showsNone(roomId, kind);
    }

    private void storeCards(Long roomId, List<ActionCardDto> cards, boolean showsNone) {
        repository.deleteCardsOf(roomId);
        for (int i = 0; i < cards.size(); i++) {
            repository.persistCard(MenuMapper.toEntity(cards.get(i), roomId, i));
        }
        if (roomId != null) {
            repository.setShowsNone(roomId, CARD, showsNone);
        }
    }

    private void storeWidgets(Long roomId, List<WidgetConfigDto> widgets, boolean showsNone) {
        repository.deleteWidgetsOf(roomId);
        for (int i = 0; i < widgets.size(); i++) {
            repository.persistWidget(MenuMapper.toEntity(widgets.get(i), roomId, i));
        }
        if (roomId != null) {
            repository.setShowsNone(roomId, WIDGET, showsNone);
        }
    }

    private List<Chosen> cards(Long roomId) {
        return repository.cardsOf(roomId).stream()
                .map(card -> new Chosen(CARD, card.id, card.moduleKey, card.cardKey)).toList();
    }

    private List<Chosen> widgets(Long roomId) {
        return repository.widgetsOf(roomId).stream()
                .map(widget -> new Chosen(WIDGET, widget.id, widget.moduleKey, widget.widgetKey)).toList();
    }

    /** The room's own rows, none for the property scope. */
    private List<MenuItemConfig> roomConfigs(Long roomId) {
        return roomId == null ? List.of() : repository.configsOf(roomId);
    }

    private void validateConfigEntries(Long roomId, List<MenuItemConfigEntryDto> entries) {
        Set<String> catalogueKeys = new HashSet<>(catalogueKeys());
        List<MenuItemConfig> propertyConfigs = repository.configsOf(null);
        Set<String> seen = new HashSet<>();
        List<ApiErrorDetail> aboveCeiling = new ArrayList<>();
        for (MenuItemConfigEntryDto entry : entries) {
            if (!catalogueKeys.contains(entry.getMenuItemKey())) {
                throw ApiErrors.badRequest("unknown-menu-item",
                        "'" + entry.getMenuItemKey() + "' is not in the menu catalogue");
            }
            if (!seen.add(entry.getMenuItemKey())) {
                throw ApiErrors.badRequest("duplicate-menu-item",
                        "'" + entry.getMenuItemKey() + "' appears twice in the scope's entries");
            }
            if (MANDATORY_KEYS.contains(entry.getMenuItemKey())
                    && (Boolean.FALSE.equals(entry.getEnabled()) || entry.getSortIndex() != null)) {
                // either scope — REQ-948. Icon and label overrides on a
                // mandatory item stay perfectly legal; only enablement and
                // ordering are taken away.
                throw ApiErrors.badRequest("menu-item-mandatory",
                        "'" + entry.getMenuItemKey() + "' is mandatory — it cannot be disabled or re-ordered");
            }
            if (entry.getLabel() != null && !entry.getLabel().isEmpty()) {
                requireSupportedLanguageKeys(entry.getLabel().keySet(), "label");
            }
            // ceiling amendment rule 2: a room cannot enable what the
            // property has disabled — the hotel doesn't offer it
            if (roomId != null && Boolean.TRUE.equals(entry.getEnabled())
                    && !enabled(propertyConfigs, List.of(), entry.getMenuItemKey())) {
                aboveCeiling.add(new ApiErrorDetail(
                        "'" + entry.getMenuItemKey() + "' is disabled at the property scope — the property is"
                                + " the ceiling, a room cannot enable it")
                        .scope("property")
                        .reference(entry.getMenuItemKey()));
            }
        }
        if (!aboveCeiling.isEmpty()) {
            throw ApiErrors.conflict("item-disabled-at-property",
                    "A room can only offer what the property offers — nothing was changed", aboveCeiling);
        }
    }

    private void validateCards(Long roomId, List<ActionCardDto> cards) {
        if (cards.size() > MAX_CARDS_PER_SCOPE) {
            throw ApiErrors.badRequest("too-many-cards",
                    "A scope holds at most " + MAX_CARDS_PER_SCOPE + " action cards");
        }
        validateChoice(roomId, CARD,
                cards.stream().map(dto -> new Chosen(CARD, null, dto.getModule(), dto.getCard())).toList(),
                names(moduleHostControl.homeCards(), HomeCard::key));
    }

    private void validateWidgets(Long roomId, List<WidgetConfigDto> widgets, List<WidgetConfigDto> stored) {
        validateChoice(roomId, WIDGET,
                widgets.stream().map(dto -> new Chosen(WIDGET, null, dto.getModule(), dto.getWidget())).toList(),
                names(moduleHostControl.homeWidgets(), HomeWidget::key));
        List<WidgetConfigDto> known = new ArrayList<>(stored);
        if (roomId != null) {
            known.addAll(widgetDtos(null)); // a room's own choice begins with the property's
        }
        validateStartValues(widgets, known);
    }

    /**
     * What is stored already passes: something chosen that is not offered any more, or not known
     * right now, must not keep anybody from changing the rest.
     */
    private void validateStartValues(List<WidgetConfigDto> widgets, List<WidgetConfigDto> stored) {
        for (WidgetConfigDto widget : widgets) {
            if (widget.getSettings() != null && !widget.getSettings().isEmpty() && !stored.contains(widget)
                    && !moduleHostControl.requireValidSettings(widget.getModule(), widget.getWidget(),
                            widget.getSettings())) {
                throw ApiErrors.badRequest("value-not-offered", "The module '" + widget.getModule()
                        + "' has no content yet, so nothing can be set in its widget");
            }
        }
    }

    /** Each offered, chosen once and of a section that is enabled in the scope. */
    private void validateChoice(Long roomId, String kind, List<Chosen> choice, Set<String> offered) {
        List<MenuItemConfig> propertyConfigs = repository.configsOf(null);
        List<MenuItemConfig> roomConfigs = roomConfigs(roomId);
        Set<String> seen = new HashSet<>();
        List<ApiErrorDetail> disabledTargets = new ArrayList<>();
        for (Chosen chosen : choice) {
            if (!offered.contains(chosen.name())) {
                throw ApiErrors.badRequest("unknown-" + kind,
                        "No module offers the " + kind + " '" + chosen.name() + "'");
            }
            if (!seen.add(chosen.name())) {
                throw ApiErrors.badRequest("duplicate-" + kind,
                        "The " + kind + " '" + chosen.name() + "' is chosen twice");
            }
            if (!enabled(propertyConfigs, roomConfigs, chosen.module())) {
                disabledTargets.add(new ApiErrorDetail(
                        chosen.label() + " leads to a section that is disabled in scope " + scopeName(roomId))
                        .scope(scopeName(roomId))
                        .reference(chosen.module()));
            }
        }
        if (!disabledTargets.isEmpty()) {
            throw ApiErrors.conflict("target-disabled",
                    "A " + kind + " targets a menu item that is disabled in this scope (invariant 2)",
                    disabledTargets);
        }
    }

    /** The names of {@link Chosen} for everything the modules offer. */
    private static <T> Set<String> names(Map<String, List<T>> offered, Function<T, String> keyOf) {
        return offered.entrySet().stream()
                .flatMap(entry -> entry.getValue().stream().map(offer -> entry.getKey() + "/" + keyOf.apply(offer)))
                .collect(Collectors.toSet());
    }

    /** JSON {@code null} in a list passes the contract's validation. */
    private static void requireNoNull(List<?> choice) {
        if (choice.stream().anyMatch(java.util.Objects::isNull)) {
            throw ApiErrors.badRequest("validation-failed", "The list must not contain null");
        }
    }

    private static void requireSupportedLanguageKeys(Set<String> keys, String field) {
        for (String key : keys) {
            if (!"de".equals(key) && !"en".equals(key)) {
                throw ApiErrors.badRequest("invalid-language-key",
                        field + " uses unsupported language key '" + key + "' (v1: de, en)");
            }
        }
    }

    private List<String> catalogueKeys() {
        return repository.catalogue().stream().map(definition -> definition.key).toList();
    }

    /**
     * The property's set also has to hold in every room that inherits it: a room's
     * opt-out of a section would strand what leads there. Asked for every room once the
     * property's set is stored, and for one room that may have given up its own.
     */
    private void requireActiveWhereInherited(Long roomId, String kind, Function<Long, List<Chosen>> chosenIn) {
        List<MenuItemConfig> propertyConfigs = repository.configsOf(null);
        List<ApiErrorDetail> stranded = new ArrayList<>();
        Set<Chosen> reported = new HashSet<>();
        for (Long room : roomId == null ? roomControl.allRoomIds() : List.of(roomId)) {
            if (follows(room, kind, chosenIn.apply(room))) {
                collectStranded(room, kind, chosenIn, propertyConfigs, roomConfigs(room), stranded, reported);
            }
        }
        if (!stranded.isEmpty()) {
            throw ApiErrors.conflict("target-disabled",
                    "A " + kind + " targets a menu item that is disabled in a room inheriting the property's "
                            + kind + "s (invariant 2) — nothing was changed",
                    stranded);
        }
    }

    /**
     * Invariant 3 evidence for one scope: everything the scope RESOLVES to (its
     * own set, else the inherited property set) whose section is disabled in
     * that scope's resolved menu. Each is reported ONCE, in the first affected
     * scope that strands it: a property-level card inherited by several rooms is
     * one offender, not one per room.
     */
    private void collectStranded(Long scopeRoomId, String kind, Function<Long, List<Chosen>> chosenIn,
            List<MenuItemConfig> propertyConfigs, List<MenuItemConfig> roomConfigs, List<ApiErrorDetail> offenders,
            Set<Chosen> reported) {
        List<Chosen> resolved = chosenIn.apply(scopeRoomId);
        if (scopeRoomId != null && follows(scopeRoomId, kind, resolved)) {
            resolved = chosenIn.apply(null); // wholesale inheritance
        }
        for (Chosen chosen : resolved) {
            if (!enabled(propertyConfigs, roomConfigs, chosen.module()) && reported.add(chosen)) {
                offenders.add(new ApiErrorDetail(
                        chosen.label() + " leads to a section that would be disabled in scope "
                                + scopeName(scopeRoomId))
                        .scope(scopeName(scopeRoomId))
                        .reference(chosen.name()));
            }
        }
    }

    /**
     * CEILING resolution: {@code enabled(room, k) = enabled(property, k) AND
     * room-override(k, default true)}. A property-level disable wins over any
     * explicit room-level enable — room overrides are pure opt-outs. Takes the
     * rows, so that a caller asking for many keys reads them once.
     *
     * @param roomConfigs empty for the property scope
     */
    private static boolean enabled(List<MenuItemConfig> propertyConfigs, List<MenuItemConfig> roomConfigs,
            String menuItemKey) {
        // no row at any scope can take a mandatory one away
        return MANDATORY_KEYS.contains(menuItemKey)
                || !disabledBy(propertyConfigs, menuItemKey) && !disabledBy(roomConfigs, menuItemKey);
    }

    private static boolean disabledBy(List<MenuItemConfig> configs, String menuItemKey) {
        MenuItemConfig config = configOf(configs, menuItemKey);
        return config != null && Boolean.FALSE.equals(config.enabled);
    }

    private static String scopeName(Long roomId) {
        return roomId == null ? "property" : "room:" + roomId;
    }
}
