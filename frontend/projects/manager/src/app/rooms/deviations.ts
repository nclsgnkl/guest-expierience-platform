import type {
  ActionCardDto,
  HomeCatalogueDto,
  LanguageCode,
  MenuItemConfigEntryDto,
  MenuItemDefinitionDto,
  RoomDto,
  RoomOverridesDto,
  WidgetConfigDto,
} from '@gxp/api-client';

import { RoomPage, houseCatalogue, textIn } from '../core/guest-app/sections';
import { APPEARANCE_TEXTS, LANGUAGE_TEXTS } from '../core/house/start-choices';
import type { TextService } from '../core/i18n/text.service';
import type { Stored } from '../core/page/stored';
import { holdsSomething } from '../core/rooms/room-overrides';
import type { RoomSettings } from '../core/rooms/room-settings';

/** One thing that is different in a room than in the rest of the property. */
export interface Deviation {
  readonly key: string;
  readonly text: string;
  /** Where it is edited. */
  readonly page: RoomPage;
  /** Whether something that somebody put together gets lost with it. */
  readonly isChoice: boolean;
  /** Back to the property; false when the box has something else by now than what is shown here. */
  readonly reset: () => Promise<boolean>;
}

/** What the texts need to know about the property. */
export interface HouseScreen {
  readonly sections: readonly MenuItemDefinitionDto[];
  readonly menu: readonly MenuItemConfigEntryDto[];
  readonly offered: HomeCatalogueDto;
  /** As guests read it. */
  readonly titleOf: (title: Readonly<Record<string, string>>) => string;
}

type Texts = Pick<TextService, 't'> & { readonly language: LanguageCode };

export function deviationsOf(
  room: RoomDto,
  overrides: RoomOverridesDto | undefined,
  house: HouseScreen,
  settings: RoomSettings,
  texts: Texts,
): Deviation[] {
  return [
    ...lookOf(room, settings, texts),
    ...menuOf(room.id!, overrides?.menu ?? [], house, settings, texts),
    ...choicesOf(room.id!, overrides, house, settings, texts),
  ];
}

function lookOf(room: RoomDto, settings: RoomSettings, { t }: Texts): Deviation[] {
  const without = (field: keyof RoomDto, text: string): Deviation => ({
    key: field,
    text,
    page: 'look',
    isChoice: false,
    reset: () => change(settings.room(room.id!), room, { ...room, [field]: undefined }),
  });
  const { artworkAssetId, defaultLanguage, defaultAppearance } = room;
  return [
    ...(artworkAssetId != null ? [without('artworkAssetId', t('deviation.artwork'))] : []),
    ...(defaultLanguage != null
      ? [
          without(
            'defaultLanguage',
            t('deviation.language', { value: t(LANGUAGE_TEXTS[defaultLanguage]) }),
          ),
        ]
      : []),
    ...(defaultAppearance != null
      ? [
          without(
            'defaultAppearance',
            t('deviation.appearance', { value: t(APPEARANCE_TEXTS[defaultAppearance]) }),
          ),
        ]
      : []),
  ];
}

function menuOf(
  roomId: number,
  menu: MenuItemConfigEntryDto[],
  house: HouseScreen,
  settings: RoomSettings,
  { t, language }: Texts,
): Deviation[] {
  const without = (
    key: string,
    text: string,
    edit: (entry: MenuItemConfigEntryDto) => MenuItemConfigEntryDto,
  ): Deviation => ({
    key: `menu-${key}`,
    text: t('deviation.menu', { text }),
    page: 'menu',
    isChoice: false,
    reset: () => change(settings.menu(roomId), menu, menu.map(edit).filter(holdsSomething)),
  });
  return [
    ...houseCatalogue(house.sections, house.menu).flatMap(({ key, label }) => {
      const own = menu.find(({ menuItemKey }) => menuItemKey === key);
      const section = textIn(label, language);
      const only = (change: Partial<MenuItemConfigEntryDto>) => (entry: MenuItemConfigEntryDto) =>
        entry.menuItemKey === key ? { ...entry, ...change } : entry;
      const name = nameText(own?.label ?? {}, section, { t, language });
      return [
        ...(own?.enabled != null
          ? [
              without(
                `${key}-on`,
                t(own.enabled ? 'deviation.shown' : 'deviation.hidden', { section }),
                only({ enabled: undefined }),
              ),
            ]
          : []),
        ...(name ? [without(`${key}-name`, name, only({ label: undefined }))] : []),
        ...(own?.iconOverride != null
          ? [
              without(
                `${key}-icon`,
                t('deviation.icon', { section }),
                only({ iconOverride: undefined }),
              ),
            ]
          : []),
      ];
    }),
    ...(menu.some(({ sortIndex }) => sortIndex != null)
      ? [without('order', t('deviation.order'), (entry) => ({ ...entry, sortIndex: undefined }))]
      : []),
  ];
}

/** The own name in the language of the app, else that for the guests in the other one. */
function nameText(
  own: Readonly<Record<string, string>>,
  section: string,
  { t, language }: Texts,
): string | undefined {
  if (own[language]) {
    return t('deviation.name', { section, name: own[language] });
  }
  const [other] = Object.entries(own);
  return (
    other &&
    t('deviation.nameIn', {
      section,
      name: other[1],
      language: t(LANGUAGE_TEXTS[other[0] as LanguageCode]),
    })
  );
}

function choicesOf(
  roomId: number,
  overrides: RoomOverridesDto | undefined,
  { offered, titleOf }: HouseScreen,
  settings: RoomSettings,
  { t, language }: Texts,
): Deviation[] {
  const listed = (titles: readonly string[]) => new Intl.ListFormat(language).format(titles);
  const cards: ActionCardDto[] | null = overrides?.cards ?? null;
  const widgets: WidgetConfigDto[] | null = overrides?.widgets ?? null;
  const cardTitles = (cards ?? []).map(({ module, card }) => {
    const offer = offered.cards.find((one) => one.module === module && one.card === card);
    return offer ? titleOf(offer.title) : card;
  });
  const widgetTitles = (widgets ?? []).map(({ module, widget }) => {
    const offer = offered.widgets.find((one) => one.module === module && one.widget === widget);
    return offer ? titleOf(offer.title) : widget;
  });
  return [
    ...(cards
      ? [
          {
            key: 'cards',
            text:
              cards.length > 0
                ? t('deviation.cards', { titles: listed(cardTitles) })
                : t('deviation.noCards'),
            page: 'home' as const,
            isChoice: cards.length > 0,
            reset: () => change(settings.cards(roomId), cards, null),
          },
        ]
      : []),
    ...(widgets
      ? [
          {
            key: 'widgets',
            text:
              widgets.length > 0
                ? t('deviation.widgets', { titles: listed(widgetTitles) })
                : t('deviation.noWidgets'),
            page: 'home' as const,
            isChoice: widgets.length > 0,
            reset: () => change(settings.widgets(roomId), widgets, null),
          },
        ]
      : []),
  ];
}

/** Saves against the version that is read now, but only when that is still what somebody saw. */
async function change<V>(stored: Stored<V>, shown: V, next: V): Promise<boolean> {
  await stored.load();
  if (JSON.stringify(stored.current()!.value) !== JSON.stringify(shown)) {
    return false;
  }
  await stored.save(next);
  return true;
}
