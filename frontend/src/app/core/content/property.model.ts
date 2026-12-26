import type { LanguageCode } from '../i18n/translation.model';
import type { AppearanceMode } from '../preferences/preference-gateway';

/**
 * Content-service contract: the config is fed from `GET /api/guest/content`
 * through `guest-content.mapper.ts` — one payload, `home` nested inside it.
 *
 * Two shapes of the same config live here, deliberately:
 *
 *   - the **authored** one (`PropertyConfig`, `MenuItem`, `ActionCard`) —
 *     guest-facing prose is a per-language map, exactly what the wire
 *     delivers (server-resolved templates, one entry per offered language);
 *   - the **resolved** one (`ResolvedPropertyConfig`, …) — the same shape with
 *     one language already chosen, which is all any component ever sees.
 *     A language switch re-resolves from data already held and fetches
 *     nothing.
 *
 * They share one generic shape each, so the two cannot drift apart when a
 * field is added. `PropertyContentService.property` is the only thing that
 * turns the first into the second.
 *
 * Changes for the wire era:
 *   - `guestName` + the `{guestName}` interpolation are GONE — the server
 *     resolves every template; the client renders verbatim.
 *   - `home` is nullable: the vacant payload simply carries no `home`, and
 *     menu/settings/standby must render without it.
 *   - assets are ids (`logoAssetId`, `artworkAssetId`) fetched with the
 *     device token via `GuestAssetService` — never a bare `<img src>`.
 *   - `menuItems` and `home.cards` are server-resolved and server-ordered
 *     — the old "exactly 5 / exactly 4" arms are gone. Their
 *     counts are bounded by the contract's own `maxItems`
 *     (`GuestMenu.items` 50, `GuestHome.actionCards` 4), which is a
 *     WIRE bound for payload sanity — not a layout one. How many menu items
 *     the sidebar shows is a layout decision and lives in
 *     `layout/sidebar/`, never here.
 *   - `branding` is nullable: an invalid brand hex is rejected at the
 *     boundary and the token-layer defaults stay in force.
 */

export type { LanguageCode, AppearanceMode };

/** A value authored once per language, keyed by BCP-47 primary subtag. */
export type Localized<T = string> = Record<LanguageCode, T>;

export interface LanguageOption {
  code: LanguageCode; // 'de' — also written to <html lang>
  shortLabel: string; // 'DE' — the status bar's compact label
  label: string; // 'Deutsch' — endonym: a language's name is written in its own language, so it is never translated
  locale: string; // 'de-DE' — what Intl gets, including the clock's 12h/24h convention
}

/** Labels come from the translation catalogue, not from config. */
export interface AppearanceOption {
  mode: AppearanceMode;
  icon: string; // Phosphor glyph name
}

/**
 * The language-independent slice of the property's configuration: which
 * options a guest is offered and which default applies when nothing is
 * stored. Safe to read before any language is known, which is what
 * lets `PreferencesService` stay a leaf that injects no content service.
 */
export interface PropertySettingsConfig {
  languages: LanguageOption[]; // available, in display order
  defaultLanguage: LanguageCode; // property-configured default
  appearances: AppearanceOption[]; // available, in display order
  defaultAppearance: AppearanceMode; // property-configured default
}

export interface PropertyBranding {
  primary: string; // --brand-primary override
  primaryDeep: string; // --brand-primary-deep override
  secondary: string; // --brand-secondary override
}

interface MenuItemShape<TText> {
  id: string; // the server's menu item key, e.g. 'home' | 'info' | … | 'einstellungen'
  label: TText;
  icon: string; // Phosphor glyph name (validated against the registered set at the boundary)
  route: string; // e.g. '' for Home, '/info', '/surroundings', …
  // The section's module content, opaque to the app: parsed by the module
  // named like `id`, or null when there is nothing to show (none delivered, no
  // such module in this build, or one it cannot show). Required on purpose.
  module: object | null;
}

interface ActionCardShape<TText> {
  id: string; // client-derived, stable per payload — @for track only
  icon: string; // Phosphor glyph name
  header: TText;
  description: TText;
  route: string; // the server-resolved targetRoute, used directly
}

/** The home-screen half — present only while the room is OCCUPIED. */
interface HomeContentShape<TText> {
  heroSubtitle: TText;
  headline: TText; // server-resolved; rendered verbatim, no client interpolation
  paragraph: TText;
  artworkAssetId: number | null; // absent → the existing no-artwork fallback
  cards: ActionCardShape<TText>[]; // 0–4, server-ordered
  widgets: WidgetShape<TText>[]; // server-ordered, each at most once, all known to this build
}

interface WidgetShape<TText> {
  module: string; // the `id` of the menu item it belongs to: its content and its section
  widget: string; // its key within the module
  title: TText;
  settingsVersion: string | null; // changes with what is set in it; null = nothing to set
}

interface PropertyConfigShape<TText> {
  propertyName: string; // never translated (a name)
  logoAssetId: number | null; // absent → the bundled placeholder
  branding: PropertyBranding | null; // null = invalid/rejected → token-layer defaults stay
  // resolved-enabled, server-ordered. Count bounded by the
  // contract's GuestMenu.items.maxItems (a wire bound, not a layout one).
  menuItems: MenuItemShape<TText>[];
  settings: MenuItemShape<TText>; // the fixed Einstellungen chrome (server settingsEntry) — unremovable
  settingsConfig: PropertySettingsConfig; // offered options + resolved defaults
  standbyHeadline: TText; // server-resolved standby texts
  standbyMessage: TText;
  home: HomeContentShape<TText> | null; // null while VACANT (or not yet fetched)
}

/** As delivered by the wire: every guest-facing string per offered language. */
export type MenuItem = MenuItemShape<Localized<string>>;
export type ActionCard = ActionCardShape<Localized<string>>;
export type Widget = WidgetShape<Localized<string>>;
export type HomeContent = HomeContentShape<Localized<string>>;
export type PropertyConfig = PropertyConfigShape<Localized<string>>;

/** As components see it: one language already chosen. */
export type ResolvedMenuItem = MenuItemShape<string>;
export type ResolvedActionCard = ActionCardShape<string>;
export type ResolvedWidget = WidgetShape<string>;
export type ResolvedHomeContent = HomeContentShape<string>;
export type ResolvedPropertyConfig = PropertyConfigShape<string>;
