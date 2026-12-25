import type { Localized } from '../../core/modules/module-api';

/** The module's own UI texts (`docs/design/screens-inhouse/surroundings.md`). */
export const UMGEBUNG_TEXTS = {
  /** `Intl` locale for numbers, weekdays and dates. */
  locale: { de: 'de-DE', en: 'en-GB' },

  filters: { de: 'Orte filtern', en: 'Filter places' },
  all: { de: 'Alle', en: 'All' },
  recommendations: { de: 'Empfehlungen', en: 'Our tips' },
  restaurants: { de: 'Restaurants', en: 'Restaurants' },
  cafes: { de: 'Cafés', en: 'Cafés' },
  bars: { de: 'Bars', en: 'Bars' },
  sights: { de: 'Sehenswürdigkeiten', en: 'Sights' },
  culture: { de: 'Kultur', en: 'Culture' },
  nature: { de: 'Natur & Aussicht', en: 'Nature & views' },
  swimming: { de: 'Baden', en: 'Swimming' },
  winter: { de: 'Wintersport', en: 'Winter sports' },
  family: { de: 'Familie', en: 'Family' },
  shopping: { de: 'Einkaufen', en: 'Shopping' },
  health: { de: 'Gesundheit', en: 'Health' },
  /** The stops of the departures. */
  stops: { de: 'Bus & Bahn', en: 'Bus & train' },

  /** The category of one place, where it differs from the filter's name. */
  oneRestaurant: { de: 'Restaurant', en: 'Restaurant' },
  oneCafe: { de: 'Café', en: 'Café' },
  oneBar: { de: 'Bar', en: 'Bar' },
  oneSight: { de: 'Sehenswürdigkeit', en: 'Sight' },
  oneStop: { de: 'Haltestelle', en: 'Stop' },

  /** On top of the list, before how it is ordered. */
  onePlace: { de: '1 Ort', en: '1 place' },
  places: { de: '{n} Orte', en: '{n} places' },
  /** With stops alone. */
  onlyStop: { de: '1 Haltestelle', en: '1 stop' },
  onlyStops: { de: '{n} Haltestellen', en: '{n} stops' },
  nearestFirst: { de: 'nächste zuerst', en: 'nearest first' },
  recommendedFirst: { de: 'Empfehlungen zuerst, dann nächste', en: 'our tips first, then nearest' },
  morePlaces: { de: 'Weitere Orte werden geladen …', en: 'Loading more places …' },

  recommendation: { de: 'Empfehlung', en: 'Our tip' },
  partner: { de: 'Partner der Unterkunft', en: 'Partner of your accommodation' },
  benefit: { de: 'Gästevorteil', en: 'Guest benefit' },

  metres: { de: '{n}\u00a0m', en: '{n}\u00a0m' },
  kilometres: { de: '{n}\u00a0km', en: '{n}\u00a0km' },
  crowFlies: { de: 'Luftlinie', en: 'as the crow flies' },
  address: { de: 'Adresse', en: 'Address' },
  phone: { de: 'Telefon', en: 'Phone' },

  today: { de: 'Heute {hours}', en: 'Today {hours}' },
  /** What is left of the day before, shortly after midnight. */
  until: { de: 'bis {time}', en: 'until {time}' },
  closed: { de: 'geschlossen', en: 'closed' },
  allDay: { de: 'rund um die Uhr', en: '24 hours' },
  hoursAsOf: {
    de: 'Stand {date} · An Feiertagen oft abweichend',
    en: 'As of {date} · Often different on public holidays',
  },
  hoursNote: { de: 'An Feiertagen oft abweichend', en: 'Often different on public holidays' },

  /** Of a stop: what leaves there, before the lines in a row of the list. */
  lines: { de: 'Linien', en: 'Lines' },
  oneLine: { de: 'Linie', en: 'Line' },
  linesHint: { de: 'antippen zeigt den Weg', en: 'tap one to see its route' },
  departures: { de: 'Abfahrten ansehen', en: 'See departures' },

  /** The way of a line. */
  toStop: { de: 'Zur Haltestelle', en: 'Back to the stop' },
  lineNamed: { de: 'Linie {line}', en: 'Line {line}' },
  ringLine: { de: 'Ringlinie ab {end}', en: 'Circular line from {end}' },
  onlyTowards: { de: 'nur Richtung {end}', en: 'only towards {end}' },
  onlyOneWay: { de: 'nur in einer Richtung', en: 'only in one direction' },
  /** Of the line at the guest's stop: the other direction is not in the picture. */
  onlyTowardsHere: {
    de: 'An dieser Haltestelle hält die Linie nur Richtung {end}. Zu sehen ist nur dieser Weg.',
    en: 'At this stop the line only calls towards {end}. Only this way is shown.',
  },
  onlyOneWayHere: {
    de: 'An dieser Haltestelle hält die Linie nur in einer Richtung. Zu sehen ist nur dieser Weg.',
    en: 'At this stop the line only calls in one direction. Only this way is shown.',
  },
  varies: {
    de: 'Viele Fahrten nehmen einen anderen Weg. Den Weg jeder Fahrt zeigen die Abfahrten.',
    en: 'Many trips take another way. The departures show the way of each trip.',
  },
  schematic: {
    de: 'Verbindung schematisch, nicht der genaue Fahrweg',
    en: 'Schematic connections, not the exact route',
  },
  routeStops: { de: 'Alle Halte', en: 'All stops' },
  routeLoading: { de: 'Linienweg wird geladen …', en: 'Loading the route …' },
  routeUnavailable: {
    de: 'Linienweg gerade nicht verfügbar',
    en: 'The route is not available right now',
  },

  benefitTitle: { de: 'Vorteil für unsere Gäste', en: 'A benefit for our guests' },
  quote: { de: '„{note}“', en: '“{note}”' },
  photo: { de: '{name}, Bild {n} von {total}', en: '{name}, picture {n} of {total}' },

  back: { de: 'Zur Liste', en: 'Back to the list' },
  onPhone: { de: 'Auf dem Handy öffnen', en: 'Open on your phone' },
  qr: { de: 'QR-Code zu {name}', en: 'QR code for {name}' },
  /** Where the code leads: the place itself, only its position, or the host's own link. */
  opensPlace: {
    de: 'Code scannen: öffnet Google Maps mit Route, Fotos und Bewertungen.',
    en: 'Scan the code to open Google Maps with directions, photos and reviews.',
  },
  opensPosition: {
    de: 'Code scannen: öffnet diese Stelle in Google Maps, auch für die Route.',
    en: 'Scan the code to open this spot in Google Maps, also for directions.',
  },
  opensLink: { de: 'Code scannen: öffnet {host}', en: 'Scan the code to open {host}' },

  map: { de: 'Karte der Umgebung', en: 'Map of the surroundings' },
  home: { de: 'Eure Unterkunft', en: 'Your accommodation' },
  enlarge: { de: 'Karte vergrößern', en: 'Enlarge map' },
  toHome: { de: 'Zur Unterkunft', en: 'To your accommodation' },
  closer: { de: 'Näher heran', en: 'Zoom in' },
  farther: { de: 'Weiter weg', en: 'Zoom out' },
  details: { de: 'Details', en: 'Details' },
  close: { de: 'Schließen', en: 'Close' },

  /** On the map, whose data it is as well. */
  mapSource: { de: '© OpenStreetMap-Mitwirkende', en: '© OpenStreetMap contributors' },
  /** Below the map, which names OpenStreetMap already; the date is that of the places. */
  mapLicence: {
    de: 'Karte und Orte: ODbL, openstreetmap.org/copyright',
    en: 'Map and places: ODbL, openstreetmap.org/copyright',
  },
  mapLicenceAsOf: {
    de: 'Karte und Orte: ODbL, openstreetmap.org/copyright · Orte vom {date}',
    en: 'Map and places: ODbL, openstreetmap.org/copyright · Places as of {date}',
  },
  /** Without a map. */
  source: {
    de: 'Orte: © OpenStreetMap-Mitwirkende (ODbL), openstreetmap.org/copyright · Stand {date}',
    en: 'Places: © OpenStreetMap contributors (ODbL), openstreetmap.org/copyright · As of {date}',
  },
  /** After it, or alone, while stops are shown. */
  stopsSource: {
    de: 'Haltestellen: DELFI e.V. / gtfs.de (CC BY 4.0), gefiltert',
    en: 'Stops: DELFI e.V. / gtfs.de (CC BY 4.0), filtered',
  },
  loading: { de: 'Wird geladen …', en: 'Loading …' },
  unavailable: {
    de: 'Umgebung gerade nicht verfügbar',
    en: 'Surroundings are not available right now',
  },
} satisfies Record<string, Localized<string>>;

export type UmgebungTexts = Record<keyof typeof UMGEBUNG_TEXTS, string>;

/** Puts what others wrote into a text as it is, whatever signs it has. */
export function fill(text: string, values: Readonly<Record<string, string | number>>): string {
  return text.replace(/\{(\w+)\}/g, (sign, name: string) => String(values[name] ?? sign));
}
