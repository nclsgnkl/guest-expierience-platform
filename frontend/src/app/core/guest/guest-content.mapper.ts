import {
  OccupancyState,
  type GuestActionCard,
  type GuestContent,
  type GuestHome,
  type GuestMenuItem,
  type GuestSettingsEntry,
  type GuestWidget,
} from '@gxp/api-client';

import { TRANSLATION_CATALOGS } from '../i18n/catalog';
import type { ModuleDefinition } from '../modules/module-api';
import { CONTENT_FALLBACK_ICON, isRegisteredIcon } from '../icons/registered-icons';
import type {
  ActionCard,
  HomeContent,
  Localized,
  MenuItem,
  PropertyBranding,
  PropertyConfig,
  PropertySettingsConfig,
  Widget,
} from '../content/property.model';
import type { StoredPreferences } from '../preferences/preference-gateway';
import { widgetKey } from './module-data.store';

/**
 * Pure mapping + boundary validation for the guest wire payloads. This is the one
 * place generated client models become the internal `PropertyConfig` shape —
 * nothing outside `core/guest/` and `core/api/` imports `@gxp/api-client`
 * models.
 *
 * Validation posture: a *server* payload failing
 * validation must not throw the app away — `GuestDataService` catches
 * {@link GuestContentMappingError} and treats it as a failed fetch
 * (STALE/DISCONNECTED path). These are deliberately softer:
 *
 *   - an invalid brand hex **rejects the branding only** (`branding: null`,
 *     token-layer defaults stay — an inline style is an injection
 *     surface);
 *   - an unregistered icon name renders the neutral fallback glyph
 *     (`CONTENT_FALLBACK_ICON`), never a crash — the seeded catalogue names
 *     are already the registered Phosphor names;
 *   - a missing or empty text costs only itself: `resolveProperty` picks
 *     another language, or shows nothing in its place;
 *   - a card or widget that cannot be shown is left out alone.
 *
 * Nothing here logs — a payload could carry property content, and no log may.
 */
export class GuestContentMappingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GuestContentMappingError';
  }
}

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
/**
 * `GuestMenu.items.maxItems` in `api/openapi.yaml`: payload sanity, not layout.
 * How many items the sidebar shows is decided in `layout/sidebar/`.
 */
const MAX_MENU_ITEMS = 50;
/** As many as fit beside the widget column. */
const MAX_CARDS = 4;

/**
 * Maps the one content payload into the internal config. Throws
 * {@link GuestContentMappingError} on structural violations.
 *
 * **Occupied implies `home`** (guest-payload-consolidation): the server
 * omits the whole stay-derived half exactly when the room is vacant, so an
 * OCCUPIED payload without `home` is a server bug — named here rather than
 * rendered as half a screen.
 */
export function mapGuestContent(
  content: GuestContent,
  modules: readonly ModuleDefinition[],
): PropertyConfig {
  const home = content.home ?? null;
  if (content.occupancy === OccupancyState.Occupied && home === null) {
    throw new GuestContentMappingError('occupancy is OCCUPIED but "home" is absent');
  }
  const settingsConfig = mapSettingsConfig(content);
  const defaultLanguage = settingsConfig.defaultLanguage;

  const items = content.menu?.items ?? [];
  if (items.length > MAX_MENU_ITEMS) {
    throw new GuestContentMappingError(`menu.items exceeds the contract's 0–${MAX_MENU_ITEMS}`);
  }
  const settingsEntry = content.menu?.settingsEntry;
  if (!settingsEntry) {
    throw new GuestContentMappingError('menu.settingsEntry is missing');
  }

  const menuItems = items.map((item) => mapMenuItem(item, modules, defaultLanguage));

  return {
    propertyName: content.property?.name ?? '',
    logoAssetId: content.property?.logoAssetId ?? null,
    branding: mapBranding(content),
    // NOT re-sorted. `api/openapi.yaml` → `GuestMenu.items`: "Resolved-enabled
    // items only, ordered by resolved sort index." The delivered order IS the
    // order, and `MenuItemShape` carries no `sortIndex` to re-derive
    // it from — a client re-sort was a second, silent opinion about ordering.
    menuItems,
    settings: mapSettingsEntry(settingsEntry),
    settingsConfig,
    standbyHeadline: texts(content.standby?.headline),
    standbyMessage: texts(content.standby?.message),
    home: home === null ? null : mapHome(home, offeredWidgets(menuItems, modules)),
  };
}

/** The stay's raw preference override, handed to `PreferencesService.hydrate()`. */
export function mapStoredPreferences(content: GuestContent): StoredPreferences | null {
  const preference = content.preference;
  if (!preference) {
    return null;
  }
  const stored: StoredPreferences = {};
  if (typeof preference.language === 'string' && preference.language !== '') {
    stored.language = preference.language;
  }
  if (
    preference.appearance === 'light' ||
    preference.appearance === 'dark' ||
    preference.appearance === 'system'
  ) {
    stored.appearance = preference.appearance;
  }
  return stored;
}

function mapSettingsConfig(content: GuestContent): PropertySettingsConfig {
  const settings = content.settings;
  if (!settings || !Array.isArray(settings.languages) || settings.languages.length === 0) {
    throw new GuestContentMappingError('settings.languages is missing or empty');
  }
  if (!Array.isArray(settings.appearances) || settings.appearances.length === 0) {
    throw new GuestContentMappingError('settings.appearances is missing or empty');
  }
  const languages = settings.languages.map((option) => {
    const code = requireText(option.code, 'settings.languages[].code');
    return {
      code,
      shortLabel: isText(option.shortLabel) ? option.shortLabel : code.toUpperCase(),
      label: isText(option.label) ? option.label : code,
      locale: isText(option.locale) ? option.locale : code,
    };
  });
  for (const option of languages) {
    if (!TRANSLATION_CATALOGS.has(option.code)) {
      throw new GuestContentMappingError(
        `offered language "${option.code}" has no registered translation catalogue`,
      );
    }
  }
  const appearances = settings.appearances.map((option) => ({
    mode: option.mode,
    icon: safeIcon(option.icon),
  }));
  const defaultLanguage = requireText(settings.defaultLanguage, 'settings.defaultLanguage');
  if (!languages.some((option) => option.code === defaultLanguage)) {
    throw new GuestContentMappingError('settings.defaultLanguage is not an offered language');
  }
  const defaultAppearance = settings.defaultAppearance;
  if (!appearances.some((option) => option.mode === defaultAppearance)) {
    throw new GuestContentMappingError('settings.defaultAppearance is not an offered appearance');
  }
  return { languages, defaultLanguage, appearances, defaultAppearance };
}

function mapBranding(content: GuestContent): PropertyBranding | null {
  const brand = content.property?.brand;
  if (!brand) {
    return null;
  }
  const { primary, primaryDeep, secondary } = brand;
  if (!HEX_COLOR.test(primary) || !HEX_COLOR.test(primaryDeep) || !HEX_COLOR.test(secondary)) {
    return null; // rejected — token-layer defaults stay in force
  }
  return { primary, primaryDeep, secondary };
}

function mapMenuItem(
  item: GuestMenuItem,
  modules: readonly ModuleDefinition[],
  defaultLanguage: string,
): MenuItem {
  return {
    id: requireText(item.key, 'menu.items[].key'),
    label: texts(item.label),
    icon: safeIcon(item.icon),
    route: requireRoute(item.route, `menu.items[${item.key}].route`),
    module: mapModule(item, modules, defaultLanguage),
  };
}

/**
 * A broken module costs its section the content and nothing else: this returns
 * `null` for it, whereas an envelope failure stays fatal. Nothing is logged —
 * module content may be a password.
 */
function mapModule(
  item: GuestMenuItem,
  modules: readonly ModuleDefinition[],
  defaultLanguage: string,
): object | null {
  // the wire really sends `"module": null`, although the model says optional
  if (item.module == null) {
    return null;
  }
  const definition = modules.find((module) => module.key === item.key);
  try {
    return definition?.parse(item.module, defaultLanguage) ?? null;
  } catch {
    return null;
  }
}

function mapSettingsEntry(entry: GuestSettingsEntry): MenuItem {
  return {
    id: requireText(entry.id, 'menu.settingsEntry.id'),
    label: texts(entry.label),
    icon: safeIcon(entry.icon),
    route: requireRoute(entry.route, 'menu.settingsEntry.route'),
    // App chrome, never a catalogue section: `GuestSettingsEntry` carries no
    // module on the wire and never will (D15 put the module on the menu item).
    module: null,
  };
}

function mapHome(home: GuestHome, offered: ReadonlySet<string>): HomeContent {
  const cards = Array.isArray(home.actionCards) ? home.actionCards : [];
  return {
    heroSubtitle: texts(home.subtitle),
    headline: texts(home.headline),
    paragraph: texts(home.paragraph),
    artworkAssetId: home.artworkAssetId ?? null,
    cards: cards
      .map(mapCard)
      .filter((card) => card !== null)
      .slice(0, MAX_CARDS),
    widgets: mapWidgets(home.widgets, offered),
  };
}

/** The widgets of the sections in the menu that this build can draw. */
function offeredWidgets(
  menuItems: readonly MenuItem[],
  modules: readonly ModuleDefinition[],
): ReadonlySet<string> {
  const keys = new Set(menuItems.map((item) => item.id));
  return new Set(
    modules
      .filter((module) => keys.has(module.key))
      .flatMap((module) =>
        Object.keys(module.widgets ?? {}).map((widget) => widgetKey(module.key, widget)),
      ),
  );
}

/** Absent in a cache from before there were widgets. */
function mapWidgets(
  widgets: readonly (GuestWidget | null)[] | undefined,
  offered: ReadonlySet<string>,
): Widget[] {
  const left = new Set(offered);
  return (Array.isArray(widgets) ? widgets : []).flatMap((entry: GuestWidget | null) => {
    const title = texts(entry?.title);
    // `delete` is true once: each widget is there at most once
    return entry &&
      Object.keys(title).length > 0 &&
      left.delete(widgetKey(entry.module, entry.widget))
      ? [
          {
            module: entry.module,
            widget: entry.widget,
            title,
            settingsVersion: entry.settingsVersion ?? null,
          },
        ]
      : [];
  });
}

/** `null` for a card without a title in any language or without a target. */
function mapCard(card: GuestActionCard | null, index: number): ActionCard | null {
  const header = texts(card?.title);
  if (!card || typeof card.targetRoute !== 'string' || Object.keys(header).length === 0) {
    return null;
  }
  return {
    // Client-derived @for track key: targetKey may repeat (two cards may
    // target the same section), so the position disambiguates.
    id: `${card.targetKey}-${index}`,
    icon: safeIcon(card.icon),
    header,
    description: texts(card.description),
    route: card.targetRoute,
  };
}

/** The languages a text is really there in; none for an empty or unreadable one. */
export function texts(value: unknown): Localized<string> {
  const entries = typeof value === 'object' && value !== null ? Object.entries(value) : [];
  return Object.fromEntries(
    entries.filter((entry): entry is [string, string] => isText(entry[1])),
  );
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function requireText(value: string | undefined | null, field: string): string {
  if (!isText(value)) {
    throw new GuestContentMappingError(`"${field}" is missing or blank`);
  }
  return value;
}

/** Routes may legitimately be the empty string (Home) — only shape-checked. */
function requireRoute(value: string | undefined | null, field: string): string {
  if (typeof value !== 'string') {
    throw new GuestContentMappingError(`"${field}" is missing`);
  }
  return value;
}

function safeIcon(name: string | undefined | null): string {
  return typeof name === 'string' && isRegisteredIcon(name) ? name : CONTENT_FALLBACK_ICON;
}
