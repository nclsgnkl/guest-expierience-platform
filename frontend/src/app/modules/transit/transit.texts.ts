import type { Localized } from '../../core/modules/module-api';

/** The module's own UI texts (`docs/design/screens-inhouse/transit.md`). */
export const TRANSIT_TEXTS = {
  /** `Intl` locale for weekday names. */
  locale: { de: 'de-DE', en: 'en-GB' },
  /** The filter by line. */
  line: { de: 'Linie', en: 'Line' },
  removeLine: { de: 'Linie entfernen', en: 'Remove line' },
  /** The filter by where the trips get. */
  direction: { de: 'Richtung', en: 'Direction' },
  removeDirection: { de: 'Richtung entfernen', en: 'Remove direction' },
  /** On top of a list that the other of the two filters narrows. */
  onlyDirections: {
    de: 'Nur Richtungen der Linie {line}',
    en: 'Only directions of line {line}',
  },
  onlyLines: { de: 'Nur Linien Richtung {direction}', en: 'Only lines towards {direction}' },
  /** The filter by start time, unset and set. */
  fromNow: { de: 'Ab jetzt', en: 'From now' },
  fromAt: { de: 'Ab {day}, {time}', en: 'From {day}, {time}' },
  backToNow: { de: 'Zurück zu jetzt', en: 'Back to now' },
  pickFrom: { de: 'Abfahrten ab …', en: 'Departures from …' },
  pickHint: { de: 'Uhrzeit antippen zum Übernehmen', en: 'Tap a time to apply it' },
  today: { de: 'Heute', en: 'Today' },
  tomorrowDay: { de: 'Morgen', en: 'Tomorrow' },
  otherDay: { de: 'Anderer Tag', en: 'Another day' },
  /** Today inside the label of the start time; "tomorrow" is below. */
  todayInLabel: { de: 'heute', en: 'today' },
  now: { de: 'jetzt', en: 'now' },
  inMinutes: { de: 'in {n} min', en: 'in {n} min' },
  tomorrow: { de: 'morgen', en: 'tomorrow' },
  cancelled: { de: 'Fällt aus', en: 'Cancelled' },
  onTime: { de: 'pünktlich', en: 'on time' },
  /** Leaves or arrives before the timetable's time. */
  early: { de: 'früher', en: 'early' },
  endsEarly: { de: 'endet früher', en: 'ends early' },
  /** When the trip reaches the destination chosen in the filter. */
  arrival: { de: 'Ankunft {time}', en: 'arrives {time}' },
  /** The stop switch in the heading, with two or more stored stops. */
  stops: { de: 'Haltestellen', en: 'Stops' },
  allStops: { de: 'Alle Haltestellen', en: 'All stops' },
  /** In place of the lines of a stop the timetable does not know. */
  noData: { de: 'Keine Daten', en: 'No data' },
  /** Leads to the chosen stops on the map of the surroundings. */
  onMap: { de: 'In der Umgebung zeigen', en: 'Show in the area' },
  keepOne: {
    de: 'Mindestens eine Haltestelle bleibt gewählt.',
    en: 'At least one stop stays selected.',
  },
  done: { de: 'Fertig', en: 'Done' },
  /** Before the name of the stop a trip leaves from. */
  leavesFrom: { de: 'ab', en: 'from' },
  cancelledInline: { de: 'fällt aus', en: 'cancelled' },
  track: { de: 'Gleis', en: 'Platform' },
  bay: { de: 'Steig', en: 'Stop' },
  route: { de: 'Weiterer Weg', en: 'Next stops' },
  noRoute: {
    de: 'Für diese Fahrt ist der Verlauf nicht bekannt.',
    en: 'The stops of this trip are not known.',
  },
  none: { de: 'Zurzeit keine Abfahrten.', en: 'No departures at the moment.' },
  noneSelected: {
    de: 'Keine Abfahrten für diese Auswahl.',
    en: 'No departures for this selection.',
  },
  loading: { de: 'Abfahrten werden geladen …', en: 'Loading departures …' },
  unavailable: {
    de: 'Abfahrten gerade nicht verfügbar',
    en: 'Departures are not available right now',
  },
  /** Column heads of the widget: times without realtime, and called so. */
  lineAndDestination: { de: 'Linie, Ziel', en: 'Line, destination' },
  planned: { de: 'Planzeit', en: 'Scheduled' },
  widgetUnavailable: { de: 'Gerade nicht verfügbar', en: 'Not available right now' },
  sources: {
    de: 'Fahrplan: DELFI e.V. / gtfs.de (CC BY 4.0), gefiltert · Echtzeit: gtfs.de (CC BY-SA 4.0)',
    en: 'Timetable: DELFI e.V. / gtfs.de (CC BY 4.0), filtered · Realtime: gtfs.de (CC BY-SA 4.0)',
  },
  bus: { de: 'Bus', en: 'Bus' },
  coach: { de: 'Fernbus', en: 'Coach' },
  tram: { de: 'Tram', en: 'Tram' },
  subway: { de: 'U-Bahn', en: 'Underground' },
  suburban: { de: 'S-Bahn', en: 'Suburban train' },
  regional: { de: 'Regionalzug', en: 'Regional train' },
  longDistance: { de: 'Fernzug', en: 'Long-distance train' },
  train: { de: 'Zug', en: 'Train' },
  ferry: { de: 'Fähre', en: 'Ferry' },
  cableCar: { de: 'Seilbahn', en: 'Cable car' },
  onDemand: { de: 'Rufbus', en: 'On-demand bus' },
} satisfies Record<string, Localized<string>>;

export type TransitTexts = Record<keyof typeof TRANSIT_TEXTS, string>;
