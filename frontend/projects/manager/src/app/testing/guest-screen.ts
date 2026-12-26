import type {
  HomeCatalogueDto,
  MenuItemDefinitionDto,
  MenuItemUseDto,
  SectionContent,
} from '@gxp/api-client';

const both = (text: string) => ({ de: text, en: `${text} (en)` });

/** For specs: a section in the catalogue of the box. */
export function section(
  key: string,
  name: string,
  defaultSortIndex: number,
  content: SectionContent = 'present',
  usedBy: MenuItemUseDto[] = [],
): MenuItemDefinitionDto {
  return {
    key,
    route: `/${key}`,
    defaultIcon: 'phosphorInfo',
    defaultSortIndex,
    label: both(name),
    introducedRelease: '1.0.0',
    mandatory: key === 'home',
    content,
    usedBy,
  };
}

/** What the modules offer; the lines depend on the stop. */
export const OFFERED: HomeCatalogueDto = {
  cards: [
    ['wifi', 'join', 'Gäste-WLAN'],
    ['info', 'check-out', 'Check-out'],
    ['info', 'rules', 'Regeln'],
    ['nearby', 'tips', 'Tipps'],
    ['nearby', 'food', 'Essen'],
  ].map(([module, card, title]) => ({
    module: module!,
    card: card!,
    icon: 'phosphorKey',
    title: both(title!),
    description: both('Bis {stay.checkOut|time} Uhr'),
  })),
  widgets: [
    {
      module: 'bus',
      widget: 'departures',
      title: both('Abfahrten'),
      fields: [
        {
          name: 'stop',
          kind: 'single',
          label: both('Haltestelle'),
          choices: ['Markt', 'Bahnhof'].map((name) => ({ value: name, label: both(name) })),
        },
        {
          name: 'lines',
          kind: 'multiple',
          label: both('Linien'),
          hint: both('Keine gewählt: alle'),
          dependsOn: 'stop',
          choices: [
            { value: '2', label: both('2'), availableFor: ['Markt', 'Bahnhof'] },
            { value: '7', label: both('7'), availableFor: ['Markt'] },
            { value: '9', label: both('9'), availableFor: ['Bahnhof'] },
          ],
        },
      ],
    },
    { module: 'weather', widget: 'today', title: both('Wetter heute'), fields: [] },
  ],
};
