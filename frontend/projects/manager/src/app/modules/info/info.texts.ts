import type { ModuleTexts } from '../../core/modules/module-api';

export const INFO_TEXTS = {
  intro: {
    de: 'Was Gäste immer wieder fragen, eine Zeile je Thema: Parken, Müll, Ruhezeiten, Telefonnummern.',
    en: 'What guests keep asking, one line for each subject: parking, waste, quiet hours, phone numbers.',
  },
  rows: { de: 'Zeilen', en: 'Lines' },
  none: {
    de: 'Noch keine Zeile. Solange das so ist, sehen Gäste eine Platzhalterseite.',
    en: 'No line yet. As long as that is so, guests see a placeholder page.',
  },
  row: { de: 'Zeile {number}', en: 'Line {number}' },
  label: { de: 'Thema', en: 'Subject' },
  value: { de: 'Was Gäste wissen sollen', en: 'What guests should know' },
  add: { de: 'Zeile hinzufügen', en: 'Add a line' },
  count: { de: '{count} von {max} Zeilen', en: '{count} of {max} lines' },
  full: {
    de: 'Mehr als {max} Zeilen passen nicht. Entferne erst eine andere.',
    en: 'No more than {max} lines fit. Remove another one first.',
  },
} satisfies ModuleTexts;
