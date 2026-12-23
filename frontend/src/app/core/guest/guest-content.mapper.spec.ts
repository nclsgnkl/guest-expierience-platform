import type { GuestActionCard, GuestContent, GuestHome, GuestWidget } from '@gxp/api-client';
import { describe, expect, it, vi } from 'vitest';

import { CONTENT_FALLBACK_ICON } from '../icons/registered-icons';
import type { ModuleDefinition } from '../modules/module-api';
import {
  GuestContentMappingError,
  mapGuestContent,
  mapStoredPreferences,
} from './guest-content.mapper';

/** Stands in for a real module: takes `{ note }`, and `boom` makes it throw. */
const MODULE: ModuleDefinition = {
  key: 'info',
  parse: (view) => {
    const { note } = view as { note?: unknown };
    if (note === 'boom') {
      throw new Error('broken module');
    }
    return typeof note === 'string' ? { note } : null;
  },
  resolve: (content) => content,
  component: class {},
  widgets: { note: { component: class {}, height: 9 }, more: { component: class {}, height: 9 } },
};

const map = (content: GuestContent) => mapGuestContent(content, [MODULE]);

/**
 * S-map — the wire boundary. Fixtures mirror
 * the dev seed (`DevDataSeeder`), so what the spec accepts is what a dev
 * backend actually serves.
 *
 * Since guest-payload-consolidation there is **one** payload: `home` is
 * nested inside it and is absent exactly when the room is vacant.
 */
function contentFixture(overrides: Partial<GuestContent> = {}): GuestContent {
  return {
    property: {
      name: 'Meine Unterkunft',
      brand: { primary: '#f45aa8', primaryDeep: '#cc49af', secondary: '#8a5cf6' },
      logoAssetId: 7,
    },
    room: { code: '1', displayName: 'Zimmer 1' },
    occupancy: 'OCCUPIED',
    guestDisplayName: 'Anna & Tom',
    settings: {
      languages: [
        { code: 'de', shortLabel: 'DE', label: 'Deutsch', locale: 'de-DE' },
        { code: 'en', shortLabel: 'EN', label: 'English', locale: 'en-GB' },
      ],
      appearances: [
        { mode: 'light', icon: 'phosphorSun' },
        { mode: 'dark', icon: 'phosphorMoon' },
      ],
      defaultLanguage: 'de',
      defaultAppearance: 'light',
    },
    preference: { language: 'en' },
    menu: {
      items: [
        { key: 'home', label: { de: 'Home', en: 'Home' }, icon: 'phosphorHouse', route: '', sortIndex: 0 },
        { key: 'info', label: { de: 'Info', en: 'Info' }, icon: 'phosphorInfo', route: '/info', sortIndex: 1 },
      ],
      settingsEntry: {
        id: 'einstellungen',
        label: { de: 'Einstellungen', en: 'Settings' },
        icon: 'phosphorGearSix',
        route: '/einstellungen',
      },
    },
    standby: {
      headline: { de: 'Meine Unterkunft', en: 'Meine Unterkunft' },
      message: { de: 'Herzlich willkommen', en: 'Welcome' },
    },
    home: homeFixture(),
    ...overrides,
  };
}

/** The vacant answer: the property half intact, the stay-derived half absent. */
function vacantFixture(): GuestContent {
  const content = contentFixture();
  delete content.guestDisplayName;
  delete content.preference;
  delete content.home;
  return { ...content, occupancy: 'VACANT' };
}

function homeFixture(overrides: Partial<GuestHome> = {}): GuestHome {
  return {
    headline: { de: 'Willkommen im Airbnb von Anna & Tom!', en: "Welcome to Anna & Tom's Airbnb!" },
    subtitle: { de: 'Schön, dass ihr da seid', en: 'Great to have you here' },
    paragraph: { de: 'Entspannt euch.', en: 'Relax.' },
    actionCards: [
      {
        icon: 'phosphorKey',
        title: { de: 'Check-Out', en: 'Check-out' },
        description: { de: 'Bis 11:00 Uhr', en: 'By 11:00' },
        targetKey: 'info',
        targetRoute: '/info',
      },
    ],
    ...overrides,
  };
}

describe('mapGuestContent', () => {
  it('maps the dev-seed-shaped payload to the internal config (happy path)', () => {
    const config = map(contentFixture());

    expect(config.propertyName).toBe('Meine Unterkunft');
    expect(config.logoAssetId).toBe(7);
    expect(config.branding).toEqual({
      primary: '#f45aa8',
      primaryDeep: '#cc49af',
      secondary: '#8a5cf6',
    });
    expect(config.menuItems.map((i) => i.id)).toEqual(['home', 'info']);
    expect(config.settings.id).toBe('einstellungen');
    expect(config.settingsConfig.defaultLanguage).toBe('de');
    expect(config.standbyMessage['de']).toBe('Herzlich willkommen');
    expect(config.home?.headline['de']).toBe('Willkommen im Airbnb von Anna & Tom!');
    expect(config.home?.cards[0]?.route).toBe('/info');
  });

  /**
   * The observable half of "delivered order", and it REPLACES an assertion that pinned the
   * opposite. This case used to be "orders menu items by sortIndex regardless
   * of wire order" — the client's own re-sort, deleted in module-content T-13.
   * `api/openapi.yaml` → `GuestMenu.items` says "Resolved-enabled items only,
   * ordered by resolved sort index", so the delivered order is authoritative
   * and a second client-side opinion about it could only ever disagree with
   * the server.
   */
  it('renders menu items in delivered order — the client never re-sorts', () => {
    const content = contentFixture();
    content.menu.items = [...content.menu.items].reverse();

    const config = map(content);
    expect(config.menuItems.map((i) => i.id)).toEqual(['info', 'home']);
  });

  it('a vacant payload maps to home: null, property half intact', () => {
    const config = map(vacantFixture());

    expect(config.home).toBeNull();
    expect(config.propertyName).toBe('Meine Unterkunft');
    expect(config.menuItems.map((i) => i.id)).toEqual(['home', 'info']);
  });

  it('rejects an OCCUPIED payload with no home — a server bug, not half a screen', () => {
    const content = contentFixture();
    delete content.home;

    expect(() => map(content)).toThrow(GuestContentMappingError);
    expect(() => map(content)).toThrow(/OCCUPIED but "home" is absent/);
  });

  it('rejects an invalid brand hex — branding null, everything else survives', () => {
    const content = contentFixture();
    content.property.brand!.primary = '#zz0000';

    const config = map(content);
    expect(config.branding).toBeNull();
    expect(config.propertyName).toBe('Meine Unterkunft');
  });

  it('renders an unknown icon name as the neutral fallback glyph, never a crash', () => {
    const content = contentFixture();
    content.menu.items[0]!.icon = 'phosphorDoesNotExist';
    content.home!.actionCards[0]!.icon = '<script>alert(1)</script>';

    const config = map(content);
    expect(config.menuItems[0]?.icon).toBe(CONTENT_FALLBACK_ICON);
    expect(config.home?.cards[0]?.icon).toBe(CONTENT_FALLBACK_ICON);
  });

  it('accepts 0 menu items and 0 cards (the contract minima)', () => {
    const content = contentFixture({ home: homeFixture({ actionCards: [] }) });
    content.menu.items = [];

    const config = map(content);
    expect(config.menuItems).toEqual([]);
    expect(config.home?.cards).toEqual([]);
  });

  describe('with broken or surplus cards', () => {
    const [CARD] = homeFixture().actionCards;
    const titled = (title: string, rest: object = {}) =>
      ({ ...CARD, title: { de: title }, ...rest }) as GuestActionCard;
    const titles = (actionCards: GuestActionCard[]) =>
      map(contentFixture({ home: homeFixture({ actionCards }) })).home!.cards.map(
        (card) => card.header['de'],
      );

    it('cuts surplus cards off', () => {
      expect(titles(['1', '2', '3', '4', '5'].map((title) => titled(title)))).toEqual([
        '1',
        '2',
        '3',
        '4',
      ]);
    });

    it.each([
      ['null', null],
      ['a card without a target', titled('x', { targetRoute: null })],
      ['a card without a title', titled('x', { title: {} })],
      ['a card with an empty title', titled(' ')],
    ])('leaves out %s alone, which then takes no place', (_, broken) => {
      const cards = [titled('1'), broken as GuestActionCard, ...['2', '3', '4'].map((t) => titled(t))];

      expect(titles(cards)).toEqual(['1', '2', '3', '4']);
    });

    it('keeps a card that only lacks its description', () => {
      expect(titles([titled('1', { description: { de: '' } })])).toEqual(['1']);
    });
  });

  describe('widgets', () => {
    const widget = (widget: string, rest: object = {}) =>
      ({ module: 'info', widget, title: { de: 'Notiz' }, ...rest }) as GuestWidget;
    const mapped = (widgets: unknown) =>
      map(contentFixture({ home: homeFixture({ widgets: widgets as GuestWidget[] }) })).home!
        .widgets;

    it('keeps their order', () => {
      expect(mapped([widget('more', { settingsVersion: null }), widget('note', { settingsVersion: 'v1' })])).toEqual([
        { module: 'info', widget: 'more', title: { de: 'Notiz' }, settingsVersion: null },
        { module: 'info', widget: 'note', title: { de: 'Notiz' }, settingsVersion: 'v1' },
      ]);
    });

    it.each([undefined, null, 'x'])('has none when the content says %s (an old cache)', (widgets) => {
      expect(mapped(widgets)).toEqual([]);
    });

    it.each([
      ['null', null],
      ['one this build does not know', widget('other')],
      ['one named like something every object has', widget('constructor')],
      ['one of an unknown module', widget('note', { module: 'other' })],
      ['one without a title', widget('note', { title: {} })],
      ['one that is there already', widget('more')],
    ])('leaves out %s alone', (_, broken) => {
      expect(mapped([widget('more'), broken]).map((entry) => entry.widget)).toEqual(['more']);
    });

    it('leaves out those of a section that is not in the menu', () => {
      const content = contentFixture({ home: homeFixture({ widgets: [widget('note')] }) });
      content.menu.items = content.menu.items.filter((item) => item.key !== 'info');

      expect(map(content).home!.widgets).toEqual([]);
    });
  });

  it('maps a catalogue larger than the sidebar without dropping or rejecting any item', () => {
    // The mapper used to reject a 6th item, citing a contract bound
    // that did not exist. The bound it enforces now is the one the contract
    // really declares (`GuestMenu.items.maxItems: 50`), and how many fit down
    // the side of the screen is the sidebar's business — a 13-row catalogue is
    // what %dev serves.
    const content = contentFixture();
    content.menu.items = Array.from({ length: 12 }, (_, i) => ({
      key: `k${i}`,
      label: { de: `Eintrag ${i}`, en: `Entry ${i}` },
      icon: 'phosphorInfo',
      route: `/k${i}`,
      sortIndex: i,
    }));

    const config = map(content);

    expect(config.menuItems).toHaveLength(12);
    expect(config.menuItems.map((i) => i.id)).toEqual(
      Array.from({ length: 12 }, (_, i) => `k${i}`),
    );
  });

  it('maps exactly maxItems menu items and rejects one more', () => {
    // The rejection message names a bound that
    // actually exists — `api/openapi.yaml` declares `GuestMenu.items.maxItems: 50`.
    const itemsOfLength = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        key: `k${i}`,
        label: { de: `Eintrag ${i}`, en: `Entry ${i}` },
        icon: 'phosphorInfo',
        route: `/k${i}`,
        sortIndex: i,
      }));

    const atTheBound = contentFixture();
    atTheBound.menu.items = itemsOfLength(50);
    expect(map(atTheBound).menuItems).toHaveLength(50);

    const overTheBound = contentFixture();
    overTheBound.menu.items = itemsOfLength(51);
    expect(() => map(overTheBound)).toThrow(
      /menu\.items exceeds the contract's 0–50/,
    );
  });

  it.each([
    ['no language', {}],
    ['an empty text', { de: ' ' }],
    ['null for a text', { de: null }],
    ['nothing at all', undefined],
  ])('takes %s anywhere without losing the rest', (_, text) => {
    const broken = text as { [key: string]: string };
    const content = contentFixture({ standby: { headline: broken, message: broken } });
    content.property.name = '';
    content.menu.items[1]!.label = broken;
    content.menu.settingsEntry.label = broken;
    Object.assign(content.home!, { headline: broken, subtitle: broken, paragraph: broken });

    const config = map(content);

    expect(config.menuItems.map((item) => item.label)).toEqual([{ de: 'Home', en: 'Home' }, {}]);
    expect(config.standbyMessage).toEqual({});
    expect(config.home?.headline).toEqual({});
    expect(config.home?.cards).toHaveLength(1);
  });

  it('keeps a text that is only there in another language than the default', () => {
    const content = contentFixture();
    content.standby.message = { de: '', en: 'Welcome' }; // defaultLanguage is 'de'

    expect(map(content).standbyMessage).toEqual({ en: 'Welcome' });
  });

  it('rejects an offered language with no registered catalogue', () => {
    const content = contentFixture();
    content.settings.languages = [
      { code: 'fr' as never, shortLabel: 'FR', label: 'Français', locale: 'fr-FR' },
    ];
    content.settings.defaultLanguage = 'fr' as never;
    expect(() => map(content)).toThrow(GuestContentMappingError);
  });

  it('rejects a default outside the offered set', () => {
    const content = contentFixture();
    content.settings.defaultAppearance = 'system';
    expect(() => map(content)).toThrow(GuestContentMappingError);
  });
});

/** One broken module costs its own section the content; only the envelope is fatal. */
describe('mapGuestContent — modules', () => {
  function withModules(home: unknown, info: unknown): GuestContent {
    const content = contentFixture();
    (content.menu.items[0] as { module?: unknown }).module = home;
    (content.menu.items[1] as { module?: unknown }).module = info;
    return content;
  }

  it('hands the view to the module named like the menu entry', () => {
    const config = map(withModules(null, { note: 'Hallo' }));

    expect(config.menuItems[1]?.module).toEqual({ note: 'Hallo' });
  });

  it('a null module is the absent case, not a crash — the wire sends null', () => {
    const config = map(withModules(null, null));

    expect(config.menuItems.map((item) => item.module)).toEqual([null, null]);
  });

  it('shows nothing for an entry this build has no module for', () => {
    const config = map(withModules({ note: 'Hallo' }, null));

    expect(config.menuItems[0]?.module).toBeNull();
  });

  it.each([
    ['rejects', {}],
    ['throws', { note: 'boom' }],
  ])('leaves out a view its module %s, keeping everything else', (_, view) => {
    const config = map(withModules(null, view));

    expect(config.menuItems.map((item) => item.id)).toEqual(['home', 'info']);
    expect(config.menuItems[1]?.module).toBeNull();
    expect(config.home).not.toBeNull();
    expect(config.settings.id).toBe('einstellungen');
  });

  it('logs nothing on a drop — the content may be a password', () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined),
    );
    try {
      map(withModules({ note: 'x' }, { note: 'boom' }));

      for (const spy of spies) {
        expect(spy).not.toHaveBeenCalled();
      }
    } finally {
      for (const spy of spies) {
        spy.mockRestore();
      }
    }
  });
});

describe('mapStoredPreferences', () => {
  it('hands the raw stay override to hydration', () => {
    expect(mapStoredPreferences(contentFixture())).toEqual({ language: 'en' });
  });

  it('absent preference → null; junk values are dropped', () => {
    expect(mapStoredPreferences(contentFixture({ preference: undefined }))).toBeNull();
    expect(
      mapStoredPreferences(contentFixture({ preference: { language: '', appearance: 'neon' } })),
    ).toEqual({});
  });
});
