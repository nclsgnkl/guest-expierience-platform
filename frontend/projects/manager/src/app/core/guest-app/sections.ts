import type {
  HomeCatalogueDto,
  LanguageCode,
  MenuItemConfigEntryDto,
  MenuItemDefinitionDto,
  RoomDto,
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

/** A section of the guest app as the property has it. */
export interface Section {
  readonly key: string;
  readonly name: string;
  readonly icon: string;
  readonly on: boolean;
  readonly content: MenuItemDefinitionDto['content'];
}

export function sectionsOf(
  catalogue: readonly MenuItemDefinitionDto[],
  config: readonly MenuItemConfigEntryDto[],
  language: LanguageCode,
): Map<string, Section> {
  return new Map(
    catalogue.map((definition) => {
      const own = config.find(({ menuItemKey }) => menuItemKey === definition.key);
      return [
        definition.key,
        {
          key: definition.key,
          name: nameOf(definition, own?.label, language),
          icon: own?.iconOverride ?? definition.defaultIcon,
          on: definition.mandatory || own?.enabled !== false,
          content: definition.content,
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
    return roomId == null
      ? text
      : t('menu.inRoom', { what: text, room: roomLink(roomId, rooms).text });
  });
  const roomIds = new Set(usedBy.map(({ roomId }) => roomId).filter((id) => id != null));
  return {
    names: new Intl.ListFormat(language).format(names),
    places: [
      ...(usedBy.some(({ roomId }) => roomId == null)
        ? [{ text: t('nav.home'), path: '/home' }]
        : []),
      ...[...roomIds].map((id) => roomLink(id, rooms)),
    ],
  };
}

export function roomLink(id: number, rooms: readonly RoomDto[]): { text: string; path: string } {
  return {
    text: rooms.find((room) => room.id === id)?.displayName ?? String(id),
    path: `/rooms/${id}`,
  };
}

/** The rooms that an error of the box is about, each once. */
export function roomsIn(details: readonly { scope?: string }[]): number[] {
  const ids = details.map(({ scope }) => Number(/^room:(\d+)$/.exec(scope ?? '')?.[1]));
  return [...new Set(ids.filter((id) => id))];
}
