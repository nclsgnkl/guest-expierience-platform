import type { MenuItemConfigEntryDto, MenuItemDefinitionDto } from '@gxp/api-client';
import { describe, expect, it } from 'vitest';

import { MenuDraft, draftsOf, entriesOf } from './menu.model';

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
  function saved(
    stored: MenuItemConfigEntryDto[],
    edit: (drafts: MenuDraft[]) => MenuDraft[],
    catalogue = CATALOGUE,
  ) {
    return entriesOf(edit(draftsOf(catalogue, stored)), catalogue, stored, 'de');
  }
  const change = (key: string, by: Partial<MenuDraft>) => (drafts: MenuDraft[]) =>
    drafts.map((draft) => (draft.key === key ? { ...draft, ...by } : draft));
  const order =
    (...keys: string[]) =>
    (drafts: MenuDraft[]) =>
      keys.map((key) => drafts.find((draft) => draft.key === key)!);

  it('holds nothing that is as in the catalogue', () => {
    expect(saved([], (drafts) => drafts)).toEqual([]);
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
    const stored = saved([], order('home', 'nearby', 'info', 'wifi', 'weather'));
    expect(stored).toEqual([
      { menuItemKey: 'nearby', sortIndex: 1 },
      { menuItemKey: 'info', sortIndex: 2 },
    ]);
    expect(draftsOf(CATALOGUE, stored).map(({ key }) => key)).toEqual([
      'home',
      'nearby',
      'info',
      'wifi',
      'weather',
    ]);
    expect(saved(stored, order('home', 'info', 'nearby', 'wifi', 'weather'))).toEqual([]);
  });

  it('keeps the places when something else is changed', () => {
    const stored = [{ menuItemKey: 'weather', sortIndex: 1 }];
    expect(draftsOf(CATALOGUE, stored).map(({ key }) => key)[2]).toBe('weather');
    expect(saved(stored, change('info', { on: false }))).toEqual([
      { menuItemKey: 'info', enabled: false },
      { menuItemKey: 'weather', sortIndex: 1 },
    ]);
  });

  it('sends the main language with another one, and still counts it as the original name', () => {
    const stored = saved([], change('wifi', { names: { de: '', en: 'Internet' } }));
    expect(stored).toEqual([{ menuItemKey: 'wifi', label: { de: 'wifi', en: 'Internet' } }]);
    expect(draftsOf(CATALOGUE, stored).find(({ key }) => key === 'wifi')!.names).toEqual({
      de: '',
      en: 'Internet',
    });
  });
});
