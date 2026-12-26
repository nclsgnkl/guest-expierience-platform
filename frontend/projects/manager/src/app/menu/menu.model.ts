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

/** Only what differs from the catalogue, so that what a later release changes there still arrives. */
export function entriesOf(
  drafts: readonly MenuDraft[],
  catalogue: Catalogue,
  stored: Config,
  mainLanguage: LanguageCode,
): MenuItemConfigEntryDto[] {
  const places = placesOf(
    drafts.map(({ key }) => key),
    catalogue,
    stored,
  );
  return drafts
    .map(({ key, on, icon, names }) => {
      const definition = catalogue.find((item) => item.key === key)!;
      const label = Object.fromEntries(Object.entries(names).filter(([, name]) => name.trim()));
      const sortIndex = places.get(key);
      return {
        menuItemKey: key,
        ...(on ? {} : { enabled: false }),
        ...(sortIndex === undefined ? {} : { sortIndex }),
        ...(icon ? { iconOverride: icon } : {}),
        // the box wants the main language with any other
        ...(Object.keys(label).length > 0
          ? { label: { [mainLanguage]: definition.label[mainLanguage]!, ...label } }
          : {}),
      };
    })
    .filter((entry) => Object.keys(entry).length > 1);
}

function placesOf(
  keys: readonly string[],
  catalogue: Catalogue,
  stored: Config,
): Map<string, number> {
  const same = (order: readonly string[]) => order.every((key, index) => key === keys[index]);
  if (same(orderOf(catalogue, stored))) {
    return new Map(
      stored
        .filter(({ sortIndex }) => sortIndex != null)
        .map(({ menuItemKey, sortIndex }) => [menuItemKey, sortIndex!]),
    );
  }
  if (same(orderOf(catalogue, []))) {
    return new Map();
  }
  const isElsewhere = (key: string, index: number) => {
    const { mandatory, defaultSortIndex } = catalogue.find((item) => item.key === key)!;
    return !mandatory && defaultSortIndex !== index;
  };
  return new Map(
    keys
      .map((key, index): [string, number] => [key, index])
      .filter(([key, index]) => isElsewhere(key, index)),
  );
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
