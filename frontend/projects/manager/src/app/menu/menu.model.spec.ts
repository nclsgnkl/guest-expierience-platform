import type { MenuItemConfigEntryDto, MenuItemDefinitionDto } from '@gxp/api-client';
import { describe, expect, it } from 'vitest';

import { MenuDraft, draftsOf, entriesOf, orderOf } from './menu.model';

const CATALOGUE = ['home', 'info', 'nearby', 'wifi', 'weather'].map(
  (key, index): MenuItemDefinitionDto => ({
    key,
    route: key === 'home' ? '' : `/${key}`,
    defaultIcon: 'phosphorInfo',
    defaultSortIndex: index,
    label: { de: key, en: `${key} en` },
    introducedRelease: '1.0.0',
    mandatory: key === 'home',
    content: 'present',
    usedBy: [],
  }),
);

describe('the menu as it is stored', () => {
  /** @param order of what is on; without it that stays as it is stored */
  function saved(
    stored: MenuItemConfigEntryDto[],
    edit: (drafts: MenuDraft[]) => MenuDraft[],
    order?: string[],
  ) {
    const drafts = edit(draftsOf(CATALOGUE, stored));
    const isOn = (key: string) => drafts.find((draft) => draft.key === key)!.on;
    return entriesOf(drafts, order ?? orderOf(CATALOGUE, stored).filter(isOn), CATALOGUE, stored);
  }
  const asItIs = (drafts: MenuDraft[]) => drafts;
  const change = (key: string, by: Partial<MenuDraft>) => (drafts: MenuDraft[]) =>
    drafts.map((draft) => (draft.key === key ? { ...draft, ...by } : draft));

  it('holds nothing that is as in the catalogue', () => {
    expect(saved([], asItIs)).toEqual([]);
    expect(
      saved(
        [
          {
            menuItemKey: 'info',
            enabled: true,
            sortIndex: undefined,
            iconOverride: 'phosphorInfo',
          },
          { menuItemKey: 'wifi', enabled: false },
        ],
        change('wifi', { on: true }),
      ),
    ).toEqual([]);
  });

  it('has a place only for what stands elsewhere, and none after the original order is back', () => {
    const stored = saved([], asItIs, ['home', 'nearby', 'info', 'wifi', 'weather']);
    expect(stored).toEqual([
      { menuItemKey: 'nearby', sortIndex: 1 },
      { menuItemKey: 'info', sortIndex: 2 },
    ]);
    expect(orderOf(CATALOGUE, stored)).toEqual(['home', 'nearby', 'info', 'wifi', 'weather']);
    expect(saved(stored, asItIs, ['home', 'info', 'nearby', 'wifi', 'weather'])).toEqual([]);
  });

  it('keeps the places when something else is changed', () => {
    const stored = [{ menuItemKey: 'weather', sortIndex: 1 }];
    expect(orderOf(CATALOGUE, stored)[2]).toBe('weather');
    expect(saved(stored, change('info', { on: false }))).toEqual([
      { menuItemKey: 'info', enabled: false },
      { menuItemKey: 'weather', sortIndex: 1 },
    ]);
  });

  it('leaves what is off where it is while the others are sorted around it', () => {
    const stored = [{ menuItemKey: 'nearby', enabled: false }];
    expect(saved(stored, asItIs, ['home', 'info', 'weather', 'wifi'])).toEqual([
      { menuItemKey: 'nearby', enabled: false },
      { menuItemKey: 'weather', sortIndex: 3 },
      { menuItemKey: 'wifi', sortIndex: 4 },
    ]);
  });

  it('has a place for every section in a room with an order of its own, or for none', () => {
    const own = (stored: MenuItemConfigEntryDto[], order: string[] | null) =>
      entriesOf(draftsOf(CATALOGUE, stored), order, CATALOGUE, stored, true);
    const pinned = own([], ['home', 'nearby', 'info', 'wifi', 'weather']);
    expect(pinned.map(({ menuItemKey, sortIndex }) => [menuItemKey, sortIndex])).toEqual([
      ['nearby', 1],
      ['info', 2],
      ['wifi', 3],
      ['weather', 4],
    ]);
    // it stays its own also where it is the same as the one of the house by now
    const same = [{ menuItemKey: 'info', sortIndex: 1 }];
    expect(own(same, ['home', 'info', 'nearby', 'wifi', 'weather'])).toEqual(same);
    expect(own(same, null)).toEqual([]);
  });

  it('holds a name in one language only', () => {
    const stored = saved([], change('wifi', { names: { de: '', en: 'Internet' } }));
    expect(stored).toEqual([{ menuItemKey: 'wifi', label: { en: 'Internet' } }]);
    expect(draftsOf(CATALOGUE, stored).find(({ key }) => key === 'wifi')!.names).toEqual({
      de: '',
      en: 'Internet',
    });
  });
});
