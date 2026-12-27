import type { ModuleTexts } from '../../core/modules/module-api';

export const INFO_TEXTS = {
  intro: {
    de: 'Was Gäste immer wieder fragen, nach Themen geordnet: Check-out, Müll, Ruhezeiten, Telefonnummern.',
    en: 'What guests keep asking, sorted into topics: check-out, waste, quiet hours, phone numbers.',
  },
  everyone: {
    de: 'Jeder Gast kann alle Themen lesen, auch eingetragene Codes. Trage nur Codes ein, die fürs ganze Haus gelten.',
    en: 'Every guest can read all topics, including any codes you enter. Only enter codes that are meant for the whole house.',
  },
  topics: { de: 'Themen', en: 'Topics' },
  count: { de: '{count} von {max}', en: '{count} of {max}' },
  none: {
    de: 'Noch kein Thema. Solange das so ist, sehen Gäste eine Platzhalterseite.',
    en: 'No topic yet. As long as that is so, guests see a placeholder page.',
  },
  add: { de: 'Thema hinzufügen', en: 'Add a topic' },
  full: {
    de: 'Mehr als {max} Themen passen nicht. Lösche erst ein anderes.',
    en: 'No more than {max} topics fit. Delete another one first.',
  },
  tooMany: {
    de: 'Das sind {count} Themen, höchstens {max} passen. Lösche einige.',
    en: 'These are {count} topics, at most {max} fit. Delete some.',
  },
  topicsWrong: {
    de: 'Hier stimmt noch etwas nicht: {topics}. Öffne „Bearbeiten“.',
    en: 'Something is not right yet: {topics}. Open “Edit”.',
  },
  clashes: {
    de: 'Das hat inzwischen auch jemand anderes geändert: {names}. Es gilt, was du gemacht hast, auch eine Löschung; Speichern ersetzt den anderen Stand.',
    en: 'Somebody else has changed this meanwhile, too: {names}. What you did counts, a deletion included; saving replaces the other version.',
  },
  edit: { de: 'Bearbeiten', en: 'Edit' },
  topic: { de: 'Thema {number}', en: 'Topic {number}' },
  ledeOnly: { de: 'Ohne Zeilen', en: 'No lines' },
  oneRow: { de: '1 Zeile', en: '1 line' },
  rowsOf: { de: '{count} Zeilen', en: '{count} lines' },
  missing: { de: '{language} unvollständig', en: '{language} incomplete' },
  incomplete: { de: 'Unvollständig: öffne das Thema.', en: 'Incomplete: open the topic.' },

  newTopic: { de: 'Neues Thema', en: 'New topic' },
  title: { de: 'Titel', en: 'Title' },
  lede: { de: 'Einleitung', en: 'Introduction' },
  needsContent: {
    de: 'Ein Thema braucht eine Einleitung oder mindestens eine Zeile.',
    en: 'A topic needs an introduction or at least one line.',
  },
  rows: { de: 'Zeilen', en: 'Lines' },
  rowsNote: {
    de: '„Groß“ passt zu kurzen Angaben wie Uhrzeit oder Code.',
    en: '“Large” suits short facts such as a time or a code.',
  },
  row: { de: 'Zeile {number}', en: 'Line {number}' },
  label: { de: 'Bezeichnung', en: 'Label' },
  value: { de: 'Angabe', en: 'Details' },
  style: { de: 'Darstellung', en: 'Shown as' },
  FACT: { de: 'Groß', en: 'Large' },
  TEXT: { de: 'Fließtext', en: 'Running text' },
  addRow: { de: 'Zeile hinzufügen', en: 'Add a line' },
  rowCount: { de: '{count} von {max} Zeilen', en: '{count} of {max} lines' },
  links: { de: 'Passt dazu', en: 'Related' },
  linksNote: {
    de: 'Höchstens {max}. Ein Knopf erscheint nur, wenn der Bereich im Zimmer aktiv ist.',
    en: 'At most {max}. A button only shows where the room has the section.',
  },
  notInMenu: { de: '{name} (nicht im Menü)', en: '{name} (not in the menu)' },
  wlan: { de: 'Gäste-WLAN', en: 'Guest Wi-Fi' },
  surroundings: { de: 'Umgebung', en: 'Surroundings' },
  transit: { de: 'Abfahrten', en: 'Departures' },
  weather: { de: 'Wetter', en: 'Weather' },
  take: { de: 'Übernehmen', en: 'Apply' },
  takeNote: {
    de: 'Gespeichert wird danach auf der Seite.',
    en: 'You save on the page afterwards.',
  },
  remove: { de: 'Thema löschen', en: 'Delete topic' },
  removeTitle: { de: '„{topic}“ löschen?', en: 'Delete “{topic}”?' },
  removeText: {
    de: 'Seine Texte gehen verloren, sobald du speicherst.',
    en: 'Its texts are lost as soon as you save.',
  },
  removeYes: { de: 'Löschen', en: 'Delete' },
} satisfies ModuleTexts;
