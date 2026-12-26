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

/** In the order of the catalogue, whatever order the sections have for guests. */
export function draftsOf(catalogue: Catalogue, config: Config): MenuDraft[] {
  return catalogue.map((definition) => {
    const { key } = definition;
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
 * @param order of the sections that guests see; null for a room that has the order of the property.
 *   What is off keeps its place among them, so that switching something off sorts nothing.
 * @param catalogue for a room as the property has it: the room then follows that in all the rest
 * @param isRoom an order of its own then has a place for every section, so that nothing moves when
 *   somebody sorts the menu of the property
 */
export function entriesOf(
  drafts: readonly MenuDraft[],
  order: readonly string[] | null,
  catalogue: Catalogue,
  stored: Config,
  isRoom = false,
): MenuItemConfigEntryDto[] {
  const keys = sortedIn(orderOf(catalogue, stored), order ?? []);
  const places = order ? placesOf(keys, catalogue, stored, isRoom) : new Map<string, number>();
  return keys
    .map((key) => {
      const { on, icon, names } = drafts.find((draft) => draft.key === key)!;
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

/** Those of the order change places with each other; all the others stay where they are. */
export function sortedIn(keys: readonly string[], order: readonly string[]): string[] {
  const next = order.values();
  return keys.map((key) => (order.includes(key) ? next.next().value! : key));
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
  if (same(orderOf(catalogue))) {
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

export function hasOrder(config: Config): boolean {
  return config.some(({ sortIndex }) => sortIndex != null);
}

/** As in the guest app: by place, and at the same one as the catalogue has them. */
export function orderOf(catalogue: Catalogue, config: Config = []): string[] {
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
export function lastInBar(shown: readonly string[]): string | undefined {
  const places = placesBeforeMore(shown.length);
  return places === undefined ? undefined : shown[places - 1];
}
