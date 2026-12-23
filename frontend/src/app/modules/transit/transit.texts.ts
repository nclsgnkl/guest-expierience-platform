import type { Localized } from '../../core/modules/module-api';

/** The module's own UI texts (`docs/design/screens-inhouse/transit.md`). */
export const TRANSIT_TEXTS = {
  /** `Intl` locale for weekday names. */
  locale: { de: 'de-DE', en: 'en-GB' },
  where: { de: 'Wohin?', en: 'Where to?' },
  all: { de: 'Alle', en: 'All' },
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
  track: { de: 'Gleis', en: 'Platform' },
  bay: { de: 'Steig', en: 'Stop' },
  route: { de: 'Weiterer Weg', en: 'Next stops' },
  noRoute: {
    de: 'Für diese Fahrt ist der Verlauf nicht bekannt.',
    en: 'The stops of this trip are not known.',
  },
  none: { de: 'Zurzeit keine Abfahrten.', en: 'No departures at the moment.' },
  loading: { de: 'Abfahrten werden geladen …', en: 'Loading departures …' },
  unavailable: {
    de: 'Abfahrten gerade nicht verfügbar',
    en: 'Departures are not available right now',
  },
  stale: {
    de: 'Stand {time} – möglicherweise nicht aktuell',
    en: 'As of {time} – may be out of date',
  },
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
