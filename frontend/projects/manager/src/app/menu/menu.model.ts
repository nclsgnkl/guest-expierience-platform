import type { LanguageCode, MenuItemConfigEntryDto, MenuItemDefinitionDto } from '@gxp/api-client';

import { placesBeforeMore } from '../core/guest-app/menu-bar';

/** A section as somebody edits it. What is empty follows the catalogue. */
export interface MenuDraft {
  readonly key: string;
  readonly on: boolean;
  readonly icon: string;
  readonly names: Readonly<Record<LanguageCode, string>>;
}

type Catalogue = readonly MenuItemDefinitionDto[];
type Config = readonly MenuItemConfigEntryDto[];

/** In the order of the guest app: by place, and at the same one as the catalogue has them. */
export function draftsOf(catalogue: Catalogue, config: Config): MenuDraft[] {
  return orderOf(catalogue, config).map((key) => {
    const definition = catalogue.find((item) => item.key === key)!;
    const own = config.find((entry) => entry.menuItemKey === key);
    const name = (language: LanguageCode) => {
      const text = own?.label?.[language]?.trim() ?? '';
      return text === definition.label[language] ? '' : text;
    };
    return {
      key,
      on: definition.mandatory || own?.enabled !== false,
      icon: own?.iconOverride === definition.defaultIcon ? '' : (own?.iconOverride ?? ''),
      names: { de: name('de'), en: name('en') },
    };
  });
}

/**
 * Only what differs from the catalogue, so that what a later release changes there still arrives.
 *
 * @param catalogue for a room as the property has it: the room then follows that in all the rest
 * @param own for a room: whether its order is its own. It then has a place for every section, so
 *   that nothing moves when somebody sorts the menu of the property.
 */
export function entriesOf(
  drafts: readonly MenuDraft[],
  catalogue: Catalogue,
  stored: Config,
  own?: boolean,
): MenuItemConfigEntryDto[] {
  const places =
    own === false
      ? new Map<string, number>()
      : placesOf(
          drafts.map(({ key }) => key),
          catalogue,
          stored,
          own ?? false,
        );
  return drafts
    .map(({ key, on, icon, names }) => {
      const label = Object.fromEntries(Object.entries(names).filter(([, name]) => name.trim()));
      const sortIndex = places.get(key);
      return {
        menuItemKey: key,
        ...(on ? {} : { enabled: false }),
        ...(sortIndex === undefined ? {} : { sortIndex }),
        ...(icon ? { iconOverride: icon } : {}),
        ...(Object.keys(label).length > 0 ? { label } : {}),
      };
    })
    .filter((entry) => Object.keys(entry).length > 1);
}

function placesOf(
  keys: readonly string[],
  catalogue: Catalogue,
  stored: Config,
  every: boolean,
): Map<string, number> {
  const same = (order: readonly string[]) => order.every((key, index) => key === keys[index]);
  if (same(orderOf(catalogue, stored))) {
    return new Map(
      stored
        .filter(({ sortIndex }) => sortIndex != null)
        .map(({ menuItemKey, sortIndex }) => [menuItemKey, sortIndex!]),
    );
  }
  if (isOriginalOrder(keys, catalogue)) {
    return new Map();
  }
  const isElsewhere = (key: string, index: number) => {
    const { mandatory, defaultSortIndex } = catalogue.find((item) => item.key === key)!;
    return !mandatory && (every || defaultSortIndex !== index);
  };
  return new Map(
    keys
      .map((key, index): [string, number] => [key, index])
      .filter(([key, index]) => isElsewhere(key, index)),
  );
}

/** Whether they stand as in the catalogue. */
export function isOriginalOrder(keys: readonly string[], catalogue: Catalogue): boolean {
  return orderOf(catalogue, []).every((key, index) => key === keys[index]);
}

export function hasOrder(config: Config): boolean {
  return config.some(({ sortIndex }) => sortIndex != null);
}

function orderOf(catalogue: Catalogue, config: Config): string[] {
  const place = ({ key, mandatory, defaultSortIndex }: MenuItemDefinitionDto) =>
    mandatory
      ? -Infinity
      : (config.find(({ menuItemKey }) => menuItemKey === key)?.sortIndex ?? defaultSortIndex);
  return catalogue
    .map((definition) => ({ key: definition.key, place: place(definition) }))
    .sort((one, other) => (one.place === other.place ? 0 : one.place - other.place))
    .map(({ key }) => key);
}

/** The last section with a place of its own in the bar of the guest app; the others are under "Mehr". */
export function lastInBar(
  keys: readonly string[],
  isOn: (key: string) => boolean,
): string | undefined {
  const shown = keys.filter(isOn);
  const places = placesBeforeMore(shown.length);
  return places === undefined ? undefined : shown[places - 1];
}
