package de.gxp.guest.control;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.api.model.ActionCardDto;
import de.gxp.api.model.AppearanceOptionDto;
import de.gxp.api.model.GuestActionCard;
import de.gxp.api.model.GuestBrand;
import de.gxp.api.model.GuestContent;
import de.gxp.api.model.GuestHome;
import de.gxp.api.model.GuestMenu;
import de.gxp.api.model.GuestMenuItem;
import de.gxp.api.model.GuestPreference;
import de.gxp.api.model.GuestPreferencesUpdate;
import de.gxp.api.model.GuestProperty;
import de.gxp.api.model.GuestRoom;
import de.gxp.api.model.GuestSettings;
import de.gxp.api.model.GuestSettingsEntry;
import de.gxp.api.model.GuestStandby;
import de.gxp.api.model.GuestWidget;
import de.gxp.api.model.GuestWidgetSettings;
import de.gxp.api.model.GuestWidgetSettingsUpdate;
import de.gxp.api.model.LanguageOptionDto;
import de.gxp.api.model.OccupancyState;
import de.gxp.api.model.PropertyDto;
import de.gxp.api.model.RoomDto;
import de.gxp.api.model.StayDto;
import de.gxp.asset.control.AssetControl;
import de.gxp.auth.control.AuthControl;
import de.gxp.menu.control.MenuControl;
import de.gxp.modulehost.control.ModuleHostControl;
import de.gxp.modulespi.HomeCard;
import de.gxp.modulespi.HomeWidget;
import de.gxp.modulespi.ModuleContext;
import de.gxp.modulespi.ModuleFile;
import de.gxp.property.control.PropertyControl;
import de.gxp.room.control.RoomControl;
import de.gxp.stay.control.StayControl;
import de.gxp.text.control.TemplateControl;
import io.quarkus.security.identity.SecurityIdentity;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.CacheControl;
import jakarta.ws.rs.core.EntityTag;
import jakarta.ws.rs.core.HttpHeaders;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;

/**
 * Control — the guest read model (REQ-416..426): the ONE place where
 * cross-feature composition is expected, deliberately read-only (spec §4)
 * plus the stay-anchored writes of preference and widget settings. Its Boundary
 * ({@code de.gxp.guest.boundary.GuestResource}) lets devices in, and previews
 * for reading, and
 * every method here derives the room EXCLUSIVELY from that authenticated
 * identity — no method takes a room, stay, device or property parameter. The
 * stay key in a write only guards it.
 *
 * <p>Resolution is NEVER re-implemented (REQ-417): the menu ceiling lives in
 * {@link MenuControl}, occupancy in {@link StayControl}, templates in
 * {@link TemplateControl} — this Control only composes their internal guest
 * reads. Vacancy is maximally data-sparing (spec
 * decision 9): no stay-derived value leaves the server for a vacant room.
 *
 * <p>Sub-package layout (constitution v1.6.0): {@code de.gxp.guest} is the
 * second feature with NO Entity — it owns no table at all, by design. It gets
 * a {@code .boundary} and a {@code .control} and nothing else; the
 * package-private {@link GuestContentVersion} sits beside this class. Every
 * one of the seven features this Control reaches into is reached through that
 * feature's public {@code *Control}, which is the only crossing spec §4
 * allows.
 */
@ApplicationScoped
public class GuestControl {

    // The fixed settings chrome (REQ-418) — verbatim from the shipped
    // frontend data (example-property.data.ts); server-side constants, not
    // DB: no configuration can remove language/theme switching.
    static final String SETTINGS_ID = "einstellungen";
    static final String SETTINGS_ICON = "phosphorGearSix";
    static final String SETTINGS_ROUTE = "/einstellungen";
    private static final Map<String, String> SETTINGS_LABELS = Map.of(
            "de", "Einstellungen",
            "en", "Settings");

    private final SecurityIdentity identity;
    private final PropertyControl propertyControl;
    private final RoomControl roomControl;
    private final MenuControl menuControl;
    private final StayControl stayControl;
    private final AssetControl assetControl;
    private final TemplateControl templateControl;
    private final GuestContentVersion contentVersion;
    private final ModuleHostControl moduleHostControl;

    GuestControl(SecurityIdentity identity, PropertyControl propertyControl, RoomControl roomControl,
            MenuControl menuControl, StayControl stayControl, AssetControl assetControl,
            TemplateControl templateControl, GuestContentVersion contentVersion,
            ModuleHostControl moduleHostControl) {
        this.identity = identity;
        this.propertyControl = propertyControl;
        this.roomControl = roomControl;
        this.menuControl = menuControl;
        this.stayControl = stayControl;
        this.assetControl = assetControl;
        this.templateControl = templateControl;
        this.contentVersion = contentVersion;
        this.moduleHostControl = moduleHostControl;
    }

    /**
     * Everything the device's room renders from, in ONE document
     * (REQ-941/942/944/946/948) — property, room, occupancy, settings,
     * resolved menu, standby texts, and for an occupied room the stay-derived
     * half: display name, the guest's own preference and {@code home}.
     *
     * <p><b>Always throws the built 200/304 Response</b>, the same shape
     * {@code AssetControl.binary} ships: an entity-carrying
     * {@code WebApplicationException} never reaches a mapper (see
     * {@code ApiErrorMappers}) and {@code ResponseStatusFilter} leaves thrown
     * responses alone. That is what lets the 304 be answered from the version
     * stamp ALONE — matched before anything is read, composed or serialized
     * (REQ-946). The retired guest ETag response filter hashed the response
     * BYTES, so it had to resolve the whole payload to say "unchanged"; it is
     * deleted rather than bypassed, so no code path that could serialize in
     * order to tag survives.
     *
     * <p>Vacancy is expressed as ABSENCE, not as a second status code
     * (REQ-944/945): a vacant room answers 200 with the property-scoped half
     * intact and no {@code guestDisplayName}, no {@code stayEndsAt}, no
     * {@code stayKey}, no {@code preference} and no {@code home}. Home's texts resolve against the active stay
     * ({@code {stay.displayName}}, {@code {stay.checkOut|time}}), so there is
     * nothing honest to serve for a room with no stay. {@code home} itself is
     * mandatory ({@link MenuControl#MANDATORY_KEYS}), so an occupied room
     * always carries it — the old 404 for a home that resolved disabled is
     * not handled here, it is unreachable (REQ-948).
     */
    @Transactional
    public GuestContent content(String ifNoneMatch) {
        long roomId = roomId();
        StayDto stay = stayOf(roomId);
        Map<String, Map<String, List<String>>> widgetSettings = stay == null
                ? Map.of() : stayControl.widgetSettingsOf(stay.getId());
        GuestPreference preference = stay == null ? null : preferenceOf(stay);
        String stayKey = stay == null ? null : stayKeyOf(stay);
        EntityTag etag = new EntityTag(
                contentVersion.stampFor(roomId, stay, stayKey, preference, widgetSettings));
        if (ifNoneMatch != null && etag.getValue().equals(ifNoneMatch.replace("\"", ""))) {
            throw new WebApplicationException(Response.notModified(etag).build());
        }

        PropertyDto property = propertyControl.guestView();
        RoomDto room = roomControl.guestView(roomId);
        List<String> languages = offeredLanguages(property);
        List<GuestMenuItem> menu = menuControl.guestResolvedMenu(roomId, languages);
        attachModules(menu, moduleContext(roomId, room, property, stay, languages));
        GuestContent content = new GuestContent()
                .property(new GuestProperty()
                        .name(property.getName())
                        .brand(new GuestBrand()
                                .primary(property.getBrandPrimary())
                                .primaryDeep(property.getBrandPrimaryDeep())
                                .secondary(property.getBrandSecondary()))
                        .logoAssetId(property.getLogoAssetId()))
                .room(new GuestRoom().code(room.getCode()).displayName(room.getDisplayName()))
                .occupancy(stay == null ? OccupancyState.VACANT : OccupancyState.OCCUPIED)
                .settings(new GuestSettings()
                        .languages(property.getLanguages())
                        .appearances(property.getAppearances())
                        .defaultLanguage(firstOffered(
                                property.getLanguages().stream().map(LanguageOptionDto::getCode).toList(),
                                stay == null ? null : stay.getLanguage(), room.getDefaultLanguage(),
                                property.getMainLanguage()))
                        .defaultAppearance(firstOffered(
                                property.getAppearances().stream().map(AppearanceOptionDto::getMode).toList(),
                                stay == null ? null : stay.getAppearance(), room.getDefaultAppearance(),
                                property.getDefaultAppearance())))
                .menu(new GuestMenu()
                        .items(menu)
                        .settingsEntry(settingsEntry(languages)))
                .standby(new GuestStandby()
                        .headline(resolveLocalized(property.getStandbyHeadline(), property, null, languages))
                        .message(resolveLocalized(property.getStandbyMessage(), property, null, languages)));
        if (stay != null) {
            content.guestDisplayName(stay.getDisplayName());
            content.stayEndsAt(stay.getCheckOut());
            content.stayKey(stayKey);
            content.preference(preference);
            content.home(home(property, room, stay, menu, roomId, languages, widgetSettings));
        }

        CacheControl cacheControl = new CacheControl();
        cacheControl.setNoCache(true);
        // JAX-RS defaults noTransform to true; the wire value stays exactly
        // the "no-cache" the kiosk has always been served
        cacheControl.setNoTransform(false);
        throw new WebApplicationException(Response.ok(content, MediaType.APPLICATION_JSON_TYPE)
                .tag(etag)
                .cacheControl(cacheControl)
                .build());
    }

    /**
     * Sets each delivered item's module view, {@code null} where there is none.
     * Modules are attached in BOTH occupancy states: their content is
     * property-scoped, so a vacant payload can carry a raw stay placeholder.
     */
    private void attachModules(List<GuestMenuItem> menu, ModuleContext context) {
        Map<String, Map<String, Object>> views = moduleHostControl.guestViews(
                menu.stream().map(GuestMenuItem::getKey).collect(Collectors.toSet()), context);
        for (GuestMenuItem item : menu) {
            item.module(views.get(item.getKey()));
        }
    }

    private ModuleContext moduleContext(long roomId, RoomDto room, PropertyDto property, StayDto stay,
            List<String> languages) {
        return new ModuleContext(
                new ModuleContext.Room(roomId, room.getCode(), room.getDisplayName()),
                stay == null ? null : new ModuleContext.Stay(stay.getId(), stay.getDisplayName(),
                        stay.getCheckIn().toInstant(), stay.getCheckOut().toInstant()),
                languages,
                templates -> resolveLocalized(templates, property, stay, languages));
    }

    /**
     * The home content (REQ-419/420/421), occupied rooms only: all templates
     * resolved server-side per offered language against the active stay — no
     * braces ever leave the server. Artwork falls back room → property.
     */
    private GuestHome home(PropertyDto property, RoomDto room, StayDto stay, List<GuestMenuItem> menu,
            long roomId, List<String> languages, Map<String, Map<String, List<String>>> widgetSettings) {
        List<GuestActionCard> cards = new ArrayList<>();
        Map<String, List<HomeCard>> offered = moduleHostControl.homeCards();
        for (ActionCardDto chosen : menuControl.guestResolvedCards(roomId)) {
            GuestMenuItem target = menu.stream()
                    .filter(item -> item.getKey().equals(chosen.getModule()))
                    .findFirst().orElse(null);
            HomeCard card = offered.getOrDefault(chosen.getModule(), List.of()).stream()
                    .filter(offer -> offer.key().equals(chosen.getCard()))
                    .findFirst().orElse(null);
            if (target == null || card == null) {
                continue; // the section is not active here, or the module does not offer the card
            }
            cards.add(new GuestActionCard()
                    .icon(card.icon())
                    .title(resolveLocalized(card.title(), property, stay, languages))
                    .description(resolveLocalized(card.description(), property, stay, languages))
                    .targetKey(target.getKey())
                    .targetRoute(target.getRoute()));
        }
        return new GuestHome()
                .headline(resolveLocalized(property.getHeadline(), property, stay, languages))
                .subtitle(resolveLocalized(property.getHeroSubtitle(), property, stay, languages))
                .paragraph(resolveLocalized(property.getParagraph(), property, stay, languages))
                .artworkAssetId(room.getArtworkAssetId() != null
                        ? room.getArtworkAssetId() : property.getArtworkAssetId())
                .actionCards(cards)
                .widgets(activeWidgets(roomId, menu).stream()
                        .map(active -> new GuestWidget()
                                .module(active.module())
                                .widget(active.widget().key())
                                .title(resolveLocalized(active.widget().title(), property, stay, languages))
                                .settingsVersion(active.widget().settings()
                                        ? GuestContentVersion.settingsVersion(active.start(),
                                                widgetSettings.getOrDefault(active.name(), Map.of()))
                                        : null))
                        .toList());
    }

    /** @param start the manager's values for its fields */
    private record ActiveWidget(String module, HomeWidget widget, Map<String, List<String>> start) {

        String name() {
            return module + "/" + widget.key();
        }
    }

    /** The room's chosen widgets that a module still offers and whose section is in its menu. */
    private List<ActiveWidget> activeWidgets(long roomId, List<GuestMenuItem> menu) {
        Set<String> active = menu.stream().map(GuestMenuItem::getKey).collect(Collectors.toSet());
        Map<String, List<HomeWidget>> offered = moduleHostControl.homeWidgets();
        return menuControl.guestResolvedWidgets(roomId).stream()
                .filter(chosen -> active.contains(chosen.getModule()))
                .flatMap(chosen -> offered.getOrDefault(chosen.getModule(), List.of()).stream()
                        .filter(offer -> offer.key().equals(chosen.getWidget()))
                        .map(offer -> new ActiveWidget(chosen.getModule(), offer, chosen.getSettings())))
                .toList();
    }

    /**
     * Guest asset delivery: only ids reachable from the device's
     * own resolved view — property logo, property default artwork, own-room
     * artwork, images in the content of the menu's modules. ANY other id, existing
     * or not, is the same 404: asset ids are
     * sequential, and a guest device must not be able to enumerate stored
     * images. Delegates to {@link AssetControl}'s thrown-Response binary path
     * (ETag / 304 / long private cache).
     */
    @Transactional
    public File asset(Long assetId, String ifNoneMatch) {
        long roomId = roomId();
        PropertyDto property = propertyControl.guestView();
        RoomDto room = roomControl.guestView(roomId);
        Set<Long> reachable = new HashSet<>();
        if (property.getLogoAssetId() != null) {
            reachable.add(property.getLogoAssetId());
        }
        if (property.getArtworkAssetId() != null) {
            reachable.add(property.getArtworkAssetId());
        }
        if (room.getArtworkAssetId() != null) {
            reachable.add(room.getArtworkAssetId());
        }
        if (assetId == null || !reachable.contains(assetId)
                && !moduleHostControl.showsImage(menuControl.guestActiveKeys(roomId), assetId)) {
            throw ApiErrors.notFound("asset-not-found", "No such asset");
        }
        return assetControl.guestBinary(assetId, ifNoneMatch);
    }

    /**
     * The live data of one section, only while the room's menu offers it. Not
     * transactional: the module may call out. {@code key} and {@code filter}
     * come from the guest and only select.
     */
    public Map<String, Object> moduleData(String key, List<String> filter) {
        return moduleHostControl.liveData(key, filter, menuControl.guestActiveKeys(roomId()))
                .orElseThrow(() -> ApiErrors.notFound("module-data-not-found", "No such data"));
    }

    /**
     * One file of a section's module, only while the room's menu offers it. Whatever
     * is wrong is the same 404. Always throws the built 200 Response, like
     * {@link AssetControl}'s: a kiosk asks for dozens at once and keeps them, as the
     * version in the address changes with the files.
     */
    @Transactional
    public File moduleFile(String key, String version, String name) {
        boolean offered = menuControl.guestActiveKeys(roomId()).contains(key);
        ModuleFile file = (offered ? moduleHostControl.file(key, version, name) : Optional.<ModuleFile>empty())
                .orElseThrow(() -> ApiErrors.notFound("module-file-not-found", "No such file"));
        CacheControl cacheControl = new CacheControl();
        cacheControl.setPrivate(true);
        cacheControl.setMaxAge(AssetControl.GUEST_MAX_AGE_SECONDS);
        throw new WebApplicationException(Response.ok(file.data(), file.mediaType())
                .header(HttpHeaders.CONTENT_ENCODING, file.gzip() ? "gzip" : null)
                .cacheControl(cacheControl)
                .build());
    }

    /**
     * The data of one widget, only while the room's home screen shows it; like
     * {@link #moduleData} otherwise.
     */
    public Map<String, Object> widgetData(String module, String widget) {
        long roomId = roomId();
        ActiveWidget shown = shownWidget(roomId, module, widget);
        StayDto stay = stayOf(roomId);
        return moduleHostControl.widgetData(module, widget, shown.start(),
                stay == null ? Map.of() : guestSettings(stay, shown))
                .orElseThrow(GuestControl::noWidget);
    }

    /** What the guest can set in one shown widget. Not transactional: the module is asked. */
    public GuestWidgetSettings widgetSettings(String module, String widget) {
        long roomId = roomId();
        ActiveWidget shown = shownWidget(roomId, module, widget);
        StayDto stay = requireStay(roomId);
        return moduleHostControl.widgetSettings(module, widget, shown.start(), guestSettings(stay, shown))
                .orElseThrow(GuestControl::noWidget);
    }

    /**
     * Stores what the guest set in one shown widget. Not transactional: the module
     * is asked first, and the write looks the stay up again under its lock. Only there
     * the stay key is compared.
     */
    public void writeWidgetSettings(String module, String widget, GuestWidgetSettingsUpdate update) {
        long roomId = roomId();
        shownWidget(roomId, module, widget);
        requireStay(roomId);
        if (!moduleHostControl.requireValidSettings(module, widget, update.getValues())) {
            throw noWidget();
        }
        stayControl.writeWidgetSettings(roomId, update.getStayKey(), module, widget, update.getValues());
    }

    private ActiveWidget shownWidget(long roomId, String module, String widget) {
        return activeWidgets(roomId, menuControl.guestResolvedMenu(roomId, List.of())).stream()
                .filter(active -> active.module().equals(module) && active.widget().key().equals(widget))
                .findFirst().orElseThrow(GuestControl::noWidget);
    }

    private static WebApplicationException noWidget() {
        return ApiErrors.notFound("widget-data-not-found", "No such data");
    }

    private StayDto requireStay(long roomId) {
        StayDto stay = stayOf(roomId);
        if (stay == null) {
            throw ApiErrors.conflict("room-vacant", "The room has no active stay");
        }
        return stay;
    }

    private Map<String, List<String>> guestSettings(StayDto stay, ActiveWidget widget) {
        return stayControl.widgetSettingsOf(stay.getId()).getOrDefault(widget.name(), Map.of());
    }

    /**
     * The guest preference write (REQ-424): whole record, both fields
     * nullable (null = follow the defaults), validated against the property's
     * offered sets (the named 400), landed on the ACTIVE stay via
     * {@link StayControl} (vacant or another stay by now → its named 409).
     *
     * <p>The offered-set check below DUPLICATES {@code PropertyControl}'s
     * {@code requireOffered}. It exists only because {@code requireOffered}
     * carried {@code @RolesAllowed("admin")} and would have thrown under the
     * guest's device identity, so the check had to be re-implemented on this
     * side. <b>That blocker is gone</b> (constitution v1.6.0, 2026-08-24:
     * authorization lives on the Boundary, no Control method is
     * role-restricted any more) — the duplication is now removable and should
     * be removed. It is left standing here because the fold is not free: the
     * guest 400 is {@code value-not-offered} (contract-declared for
     * {@code putGuestPreferences}) while {@code requireOffered} raises
     * {@code language-not-offered} / {@code appearance-not-offered}, and it
     * takes the typed enums rather than the update's nullable strings. That is
     * a separate delegation, not a drive-by of the annotation move.
     */
    @Transactional
    public void writePreferences(GuestPreferencesUpdate update) {
        long roomId = roomId();
        PropertyDto property = propertyControl.guestView();
        if (update.getLanguage() != null && property.getLanguages().stream()
                .noneMatch(option -> option.getCode().toString().equals(update.getLanguage()))) {
            throw ApiErrors.badRequest("value-not-offered",
                    "language is not in the property's offered set");
        }
        if (update.getAppearance() != null && property.getAppearances().stream()
                .noneMatch(option -> option.getMode().toString().equals(update.getAppearance()))) {
            throw ApiErrors.badRequest("value-not-offered",
                    "appearance is not in the property's offered set");
        }
        stayControl.writePreference(roomId, update.getStayKey(), update.getLanguage(), update.getAppearance());
    }

    // ------------------------------------------------------------ internals

    /** The room's active stay, else the example guest that a preview may ask for, else null. */
    private StayDto stayOf(long roomId) {
        StayDto stay = stayControl.activeStayOf(roomId);
        boolean example = stay == null
                && Boolean.TRUE.equals(identity.getAttribute(AuthControl.EXAMPLE_GUEST_ATTRIBUTE));
        return example ? ExampleGuest.of(propertyControl.guestView()) : stay;
    }

    private GuestPreference preferenceOf(StayDto stay) {
        return ExampleGuest.is(stay) ? new GuestPreference() : stayControl.preferenceOf(stay.getId());
    }

    /** A preview only needs to tell stays apart, so managers do not get to know the key itself. */
    private String stayKeyOf(StayDto stay) {
        String key = ExampleGuest.is(stay) ? "example" : stayControl.guestKeyOf(stay.getId());
        return identity.hasRole(AuthControl.ROLE_PREVIEW)
                ? UUID.nameUUIDFromBytes(key.getBytes(StandardCharsets.UTF_8)).toString() : key;
    }

    /** The room — EXCLUSIVELY from the identity, set by the auth flow. */
    private long roomId() {
        Long roomId = identity.getAttribute(AuthControl.ROOM_ATTRIBUTE);
        if (roomId == null) {
            // unreachable behind the roles of the Boundary; fail closed anyway
            throw ApiErrors.notFound("unknown-room", "No room identity");
        }
        return roomId;
    }

    /**
     * The nearest start value that the property still offers: a kiosk refuses content whose
     * default is not among the options. The property's own always is.
     */
    @SafeVarargs
    private static <T> T firstOffered(List<T> offered, T... startValues) {
        return Stream.of(startValues).filter(value -> value != null && offered.contains(value))
                .findFirst().orElseThrow();
    }

    /** Offered language codes, in display order (REQ-426: localized maps carry exactly these). */
    private static List<String> offeredLanguages(PropertyDto property) {
        return property.getLanguages().stream().map(option -> option.getCode().toString()).toList();
    }

    private GuestSettingsEntry settingsEntry(List<String> languages) {
        Map<String, String> label = new LinkedHashMap<>();
        for (String language : languages) {
            String constant = SETTINGS_LABELS.get(language);
            if (constant != null) {
                label.put(language, constant);
            }
        }
        return new GuestSettingsEntry().id(SETTINGS_ID).label(label).icon(SETTINGS_ICON).route(SETTINGS_ROUTE);
    }

    /**
     * Resolves one raw template map into a localized map over EXACTLY the
     * offered languages (REQ-420/426): checkout time/date in the property
     * timezone, each language's configured locale. A language the manager
     * has not filled in, or left empty, falls back to the main language's template, and to
     * any authored one if the main language changed after saving — the
     * kiosk must always find every offered key (REQ-426), and honest
     * untranslated text beats a hole.
     * <p>
     * {@code stay == null} for standby texts, whose allowed placeholder set has
     * no stay fields, and for module content in a vacant room, where a stay
     * placeholder resolves to ITSELF. So the "no braces ever leave the server"
     * rule holds for {@code home} only.
     */
    private Map<String, String> resolveLocalized(Map<String, String> templates, PropertyDto property,
            StayDto stay, List<String> languages) {
        Map<String, String> resolved = new LinkedHashMap<>();
        if (templates == null) {
            return resolved;
        }
        ZoneId timezone = ZoneId.of(property.getTimezone());
        for (String language : languages) {
            String template = Stream.concat(
                    Stream.of(language, property.getMainLanguage().toString()).map(templates::get),
                    templates.values().stream())
                    .filter(text -> !TemplateControl.missing(text))
                    .findFirst().orElse(null);
            if (template == null) {
                continue;
            }
            Locale locale = property.getLanguages().stream()
                    .filter(option -> option.getCode().toString().equals(language))
                    .map(option -> Locale.forLanguageTag(option.getLocale()))
                    .findFirst().orElse(Locale.forLanguageTag("de-DE"));
            resolved.put(language, templateControl.resolve(template, new TemplateControl.TemplateContext(
                    property.getName(),
                    stay == null ? null : stay.getDisplayName(),
                    stay == null ? null : stay.getCheckOut().toInstant(),
                    timezone, locale)));
        }
        return resolved;
    }
}
