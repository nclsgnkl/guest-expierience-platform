import type {
  HomeCatalogueDto,
  LanguageCode,
  MenuItemConfigEntryDto,
  MenuItemDefinitionDto,
  RoomDto,
  RoomOverridesDto,
} from '@gxp/api-client';

import type { TextService } from '../i18n/text.service';

type Texts = Readonly<Record<string, string>>;

/** What the box brings along has every language; the first one steps in all the same. */
export function textIn(texts: Texts, language: LanguageCode): string {
  return texts[language] ?? Object.values(texts)[0] ?? '';
}

/** As guests read it: the own name of that language, else that of the catalogue. */
export function nameOf(
  definition: MenuItemDefinitionDto,
  own: Texts | null | undefined,
  language: LanguageCode,
): string {
  return own?.[language]?.trim() || textIn(definition.label, language);
}

type Catalogue = readonly MenuItemDefinitionDto[];
type Config = readonly MenuItemConfigEntryDto[];

/** What a room deviates from: the catalogue with the names, icons and order of the property. */
export function houseCatalogue(catalogue: Catalogue, config: Config): MenuItemDefinitionDto[] {
  return catalogue.map((definition) => {
    const own = config.find(({ menuItemKey }) => menuItemKey === definition.key);
    return {
      ...definition,
      label: { ...definition.label, ...own?.label },
      defaultIcon: own?.iconOverride ?? definition.defaultIcon,
      defaultSortIndex: own?.sortIndex ?? definition.defaultSortIndex,
    };
  });
}

export function isOff(config: Config, key: string): boolean {
  return config.some(({ menuItemKey, enabled }) => menuItemKey === key && enabled === false);
}

/** A section of the guest app as the property has it, or one room. */
export interface Section {
  readonly key: string;
  readonly name: string;
  readonly icon: string;
  readonly on: boolean;
  /** A room can only have what the property has. */
  readonly inHouse: boolean;
  readonly content: MenuItemDefinitionDto['content'];
}

/** @param room what a room has set for itself */
export function sectionsOf(
  catalogue: Catalogue,
  house: Config,
  language: LanguageCode,
  room: Config = [],
): Map<string, Section> {
  return new Map(
    houseCatalogue(catalogue, house).map((definition) => {
      const { key, mandatory, content } = definition;
      const own = room.find(({ menuItemKey }) => menuItemKey === key);
      const inHouse = mandatory || !isOff(house, key);
      return [
        key,
        {
          key,
          name: nameOf(definition, own?.label, language),
          icon: own?.iconOverride ?? definition.defaultIcon,
          on: inHouse && (mandatory || !isOff(room, key)),
          inHouse,
          content,
        },
      ];
    }),
  );
}

/** Every card and widget that leads to the section, by name, and the pages where they are chosen. */
export function usesOf(
  { key, usedBy }: MenuItemDefinitionDto,
  offered: HomeCatalogueDto,
  rooms: readonly RoomDto[],
  language: LanguageCode,
  t: TextService['t'],
): { names: string; places: { text: string; path: string }[] } {
  const names = usedBy.map(({ kind, name, roomId }) => {
    const offer =
      kind === 'card'
        ? offered.cards.find(({ module, card }) => module === key && card === name)
        : offered.widgets.find(({ module, widget }) => module === key && widget === name);
    const title = offer ? textIn(offer.title, language) : name;
    const text = t(kind === 'card' ? 'menu.card' : 'menu.widget', { title });
    return roomId == null ? text : t('menu.inRoom', { what: text, room: roomName(roomId, rooms) });
  });
  const roomIds = new Set(usedBy.map(({ roomId }) => roomId).filter((id) => id != null));
  return {
    names: new Intl.ListFormat(language).format(names),
    places: [
      ...(usedBy.some(({ roomId }) => roomId == null)
        ? [{ text: t('nav.home'), path: '/home' }]
        : []),
      ...[...roomIds].map((id) => roomLink(id, rooms, 'home')),
    ],
  };
}

/** Those that lead to the section in one room: of its own cards and widgets, else of the property's. */
export function usesInRoom(
  usedBy: MenuItemDefinitionDto['usedBy'],
  roomId: number,
  own: Pick<RoomOverridesDto, 'cards' | 'widgets'> | undefined,
): MenuItemDefinitionDto['usedBy'] {
  const isOwn = { card: own?.cards != null, widget: own?.widgets != null };
  return usedBy
    .filter((use) => (isOwn[use.kind] ? use.roomId === roomId : use.roomId == null))
    .map(({ kind, name }) => ({ kind, name }));
}

/** Where a room deviates from the property: its menu, its home screen, its picture and start values. */
export type RoomPage = 'menu' | 'home' | 'look';

export function roomLink(
  id: number,
  rooms: readonly RoomDto[],
  page: RoomPage,
): { text: string; path: string } {
  return { text: roomName(id, rooms), path: roomPath(id, page) };
}

export function roomPath(id: number, page: RoomPage): string {
  return `/rooms/${id}/${page}`;
}

export function roomName(id: number, rooms: readonly RoomDto[]): string {
  return rooms.find((room) => room.id === id)?.displayName ?? String(id);
}

/** The rooms that an error of the box is about, each once. */
export function roomsIn(details: readonly { scope?: string }[]): number[] {
  const ids = details.map(({ scope }) => Number(/^room:(\d+)$/.exec(scope ?? '')?.[1]));
  return [...new Set(ids.filter((id) => id))];
}
