package de.gxp.menu.control;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.api.model.ActionCardDto;
import de.gxp.api.model.ApiErrorDetail;
import de.gxp.api.model.GuestMenuItem;
import de.gxp.api.model.HomeCatalogueDto;
import de.gxp.api.model.MenuItemConfigEntryDto;
import de.gxp.api.model.MenuItemDefinitionDto;
import de.gxp.audit.control.AuditControl;
import de.gxp.menu.entity.ActionCardConfig;
import de.gxp.menu.entity.MenuItemConfig;
import de.gxp.menu.entity.MenuItemConfigTranslation;
import de.gxp.menu.entity.MenuItemDefinition;
import de.gxp.menu.entity.MenuItemDefinitionTranslation;
import de.gxp.menu.entity.MenuMapper;
import de.gxp.modulehost.control.ModuleHostControl;
import de.gxp.modulespi.HomeCard;
import de.gxp.property.control.PropertyControl;
import de.gxp.room.control.RoomControl;
import de.gxp.text.control.TemplateControl;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;

/**
 * Control — menu catalogue reads, config CRUD, action-card CRUD and the
 * §5 invariants 1–3 (REQ-306..308, REQ-312..314, REQ-321/322). One Control
 * on purpose: config and cards are a single consistency unit; two Controls
 * would inject each other circularly (design decision).
 *
 * <p>Scope convention: {@code roomId == null} is the property scope.
 * Menu resolution is the CEILING rule (design amendment 2026-08-19): the
 * property is the global ceiling — a room can only offer what the property
 * offers; room overrides are pure opt-outs. Cards resolve WHOLESALE (a room
 * with ≥1 rows replaces the property set).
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

    private final MenuRepository repository;
    private final RoomControl roomControl;
    private final PropertyControl propertyControl;
    private final TemplateControl templateControl;
    private final ModuleHostControl moduleHostControl;
    private final AuditControl auditControl;

    MenuControl(MenuRepository repository, RoomControl roomControl, PropertyControl propertyControl,
            TemplateControl templateControl, ModuleHostControl moduleHostControl, AuditControl auditControl) {
        this.repository = repository;
        this.roomControl = roomControl;
        this.propertyControl = propertyControl;
        this.templateControl = templateControl;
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
        return repository.catalogue().stream()
                .map(definition -> MenuMapper.toDto(definition, translations))
                .toList();
    }

    /** What the modules offer for the home screen, whether or not their sections are enabled. */
    public HomeCatalogueDto getHomeCatalogue() {
        HomeCatalogueDto catalogue = new HomeCatalogueDto();
        moduleHostControl.homeCards().forEach((module, cards) -> cards
                .forEach(card -> catalogue.addCardsItem(MenuMapper.toDto(module, card))));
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
     * any stranded card rolls the whole change back (REQ-314).
     */
    @Transactional
    public List<MenuItemConfigEntryDto> putConfig(Long roomId, List<MenuItemConfigEntryDto> entries) {
        if (roomId != null) {
            roomControl.requireExists(roomId);
        }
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
        Set<Long> reportedCardIds = new HashSet<>();
        List<MenuItemConfig> propertyConfigs = repository.configsOf(null);
        for (Long scope : affectedScopes) {
            collectStrandedCards(scope, propertyConfigs, offenders, reportedCardIds);
        }
        if (!offenders.isEmpty()) {
            throw ApiErrors.conflict("menu-item-targeted-by-cards",
                    "Disabling would leave action cards targeting a disabled menu item — nothing was changed",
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
    public List<ActionCardDto> putCards(Long roomId, List<ActionCardDto> cards) {
        if (roomId != null) {
            roomControl.requireExists(roomId);
        }
        validateCards(roomId, cards);
        repository.deleteCardsOf(roomId);
        for (int i = 0; i < cards.size(); i++) {
            repository.persistCard(MenuMapper.toEntity(cards.get(i), roomId, i));
        }
        auditControl.record(AuditControl.ACTION_REPLACE, AuditControl.ENTITY_ACTION_CARDS, scopeId(roomId), null);
        // ceiling amendment rule 4 (invariant 2 extended): a property-scope
        // card set is also validated against every room that INHERITS it (no
        // own card rows) — a local room opt-out of the target strands the
        // card there. Applied, then validated in the same transaction.
        if (roomId == null) {
            List<ApiErrorDetail> stranded = new ArrayList<>();
            Set<Long> reportedCardIds = new HashSet<>();
            List<MenuItemConfig> propertyConfigs = repository.configsOf(null);
            for (Long inheritingRoom : roomControl.allRoomIds()) {
                if (repository.cardsOf(inheritingRoom).isEmpty()) {
                    collectStrandedCards(inheritingRoom, propertyConfigs, stranded, reportedCardIds);
                }
            }
            if (!stranded.isEmpty()) {
                throw ApiErrors.conflict("target-disabled",
                        "A card targets a menu item that is disabled in a room inheriting the property's cards"
                                + " (invariant 2) — nothing was changed",
                        stranded);
            }
        }
        return cardDtos(roomId);
    }

    // ------------------------------------------------------------ guest reads

    /**
     * Guest-read resolution (REQ-417): the room's resolved menu. Resolved-ENABLED items only —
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
     * Guest-read: the card set the room RESOLVES to — its own rows WHOLESALE,
     * else the property's. {@code GuestControl} adds what the modules say about
     * them. Not HTTP-mapped.
     */
    @Transactional
    public List<ActionCardDto> guestResolvedCards(long roomId) {
        List<ActionCardConfig> cards = repository.cardsOf(roomId);
        if (cards.isEmpty()) {
            cards = repository.cardsOf(null);
        }
        return cards.stream().map(MenuMapper::toDto).toList();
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

    /** The room's own rows, none for the property scope. */
    private List<MenuItemConfig> roomConfigs(Long roomId) {
        return roomId == null ? List.of() : repository.configsOf(roomId);
    }

    private void validateConfigEntries(Long roomId, List<MenuItemConfigEntryDto> entries) {
        Set<String> catalogueKeys = new HashSet<>(catalogueKeys());
        String mainLanguage = mainLanguage();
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
                templateControl.requireMainLanguage("label", entry.getLabel(), mainLanguage);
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
        Map<String, List<HomeCard>> offered = moduleHostControl.homeCards();
        List<MenuItemConfig> propertyConfigs = repository.configsOf(null);
        List<MenuItemConfig> roomConfigs = roomConfigs(roomId);
        Set<String> seen = new HashSet<>();
        List<ApiErrorDetail> disabledTargets = new ArrayList<>();
        for (ActionCardDto card : cards) {
            String name = card.getModule() + "/" + card.getCard();
            if (offered.getOrDefault(card.getModule(), List.of()).stream()
                    .noneMatch(offer -> offer.key().equals(card.getCard()))) {
                throw ApiErrors.badRequest("unknown-card", "No module offers the card '" + name + "'");
            }
            if (!seen.add(name)) {
                throw ApiErrors.badRequest("duplicate-card", "The card '" + name + "' is chosen twice");
            }
            if (!enabled(propertyConfigs, roomConfigs, card.getModule())) {
                disabledTargets.add(new ApiErrorDetail(
                        "Card '" + name + "' leads to a section that is disabled in scope " + scopeName(roomId))
                        .scope(scopeName(roomId))
                        .reference(card.getModule()));
            }
        }
        if (!disabledTargets.isEmpty()) {
            throw ApiErrors.conflict("target-disabled",
                    "A card targets a menu item that is disabled in this scope (invariant 2)", disabledTargets);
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

    private String mainLanguage() {
        return propertyControl.guestView().getMainLanguage().toString();
    }

    private List<String> catalogueKeys() {
        return repository.catalogue().stream().map(definition -> definition.key).toList();
    }

    /**
     * Invariant 3 evidence for one scope: every card the scope RESOLVES to
     * (its own rows, else the inherited property set) whose target is
     * disabled in that scope's resolved menu. Each card is reported ONCE —
     * in the first affected scope that strands it — matching the design's
     * "every offending card and its scope": a property-level card inherited
     * by several rooms is one offender, not one per room.
     */
    private void collectStrandedCards(Long scopeRoomId, List<MenuItemConfig> propertyConfigs,
            List<ApiErrorDetail> offenders, Set<Long> reportedCardIds) {
        List<MenuItemConfig> roomConfigs = roomConfigs(scopeRoomId);
        List<ActionCardConfig> cards = repository.cardsOf(scopeRoomId);
        if (scopeRoomId != null && cards.isEmpty()) {
            cards = repository.cardsOf(null); // wholesale inheritance (REQ-308)
        }
        for (ActionCardConfig card : cards) {
            if (!enabled(propertyConfigs, roomConfigs, card.moduleKey) && reportedCardIds.add(card.id)) {
                String name = card.moduleKey + "/" + card.cardKey;
                offenders.add(new ApiErrorDetail(
                        "Card '" + name + "' leads to a section that would be disabled in scope "
                                + scopeName(scopeRoomId))
                        .scope(scopeName(scopeRoomId))
                        .reference(name));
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
