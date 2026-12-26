import type { ModuleTexts } from '../../core/modules/module-api';

export const TRANSIT_TEXTS = {
  intro: {
    de: 'Gäste sehen, wann an den Haltestellen in eurer Nähe der nächste Bus oder Zug fährt.',
    en: 'Guests see when the next bus or train leaves from the stops near you.',
  },
  stops: { de: 'Haltestellen', en: 'Stops' },
  stopsNote: {
    de: 'Höchstens {max}. Die erste zeigt der Bildschirm zuerst, die anderen wählen Gäste selbst.',
    en: 'At most {max}. The screen begins with the first one; guests choose the others themselves.',
  },
  none: {
    de: 'Noch keine. Solange das so ist, sehen Gäste eine Platzhalterseite.',
    en: 'None yet. As long as that is so, guests see a placeholder page.',
  },
  first: { de: 'Zeigt der Bildschirm zuerst', en: 'The screen begins with it' },
  withoutData: {
    de: 'Der Fahrplan hat keine Abfahrten für diese Haltestelle. Gäste lesen dort „Keine Daten“. Vielleicht heißt sie inzwischen anders: Suche sie noch einmal.',
    en: 'The timetable has no departures for this stop. Guests read “No data” there. Perhaps it has another name by now: search for it again.',
  },
  afterSaving: {
    de: 'Abfahrten lädt die Box nach dem Speichern.',
    en: 'The box loads its departures after saving.',
  },
  area: { de: '{area} vom Ort', en: '{area} from the town' },
  areaOf: { de: '{area} von {region}', en: '{area} from {region}' },
  region: { de: 'Ort (freiwillig)', en: 'Town (optional)' },
  regionNote: {
    de: 'Haltestellen in seiner Nähe findet die Suche zuerst. Gäste sehen ihn nicht.',
    en: 'The search finds stops near it first. Guests do not see it.',
  },
  search: { de: 'Haltestelle suchen', en: 'Search for a stop' },
  searchNote: {
    de: 'Zum Beispiel „Hauptbahnhof“ oder „Marktplatz“. Bahnhöfe haben oft zwei Einträge, einen für Züge und einen für die Busse davor.',
    en: 'For example “Hauptbahnhof” or “Marktplatz”. Stations often have two entries, one for trains and one for the buses in front of them.',
  },
  waiting: {
    de: 'Die Box lädt erst den Fahrplan von ganz Deutschland, etwa 300 MB. Das dauert einige Minuten. Danach geht die Suche von selbst weiter.',
    en: 'The box first loads the timetable of all Germany, about 300 MB. This takes a few minutes. Then the search goes on by itself.',
  },
  later: {
    de: 'Der Fahrplan ist noch nicht da. Suche in einigen Minuten noch einmal.',
    en: 'The timetable is not there yet. Search again in a few minutes.',
  },
  searchOffline: {
    de: 'Die Suche braucht den Fahrplan aus dem Internet, und die Box konnte ihn nicht laden. Prüfe, ob die Box Internet hat, und suche dann noch einmal. Was gespeichert ist, bleibt und lässt sich ändern.',
    en: 'The search needs the timetable from the internet, and the box could not load it. Check whether the box is online, then search again. What is saved stays and can be changed.',
  },
  add: { de: 'Hinzufügen', en: 'Add' },
  addStop: { de: '{stop} hinzufügen', en: 'Add {stop}' },
  added: { de: 'Dabei', en: 'Added' },
  full: {
    de: 'Mehr als {max} Haltestellen passen nicht. Entferne erst eine andere.',
    en: 'No more than {max} stops fit. Remove another one first.',
  },
  timetable: { de: 'Fahrplan', en: 'Timetable' },
  loading: {
    de: 'Die Box lädt den Fahrplan, etwa 300 MB. Das dauert einige Minuten; du kannst die Seite verlassen.',
    en: 'The box is loading the timetable, about 300 MB. This takes a few minutes; you may leave the page.',
  },
  built: {
    de: 'Fahrplan vom {time}. Ohne einen neuen sehen Gäste ihn bis {until}.',
    en: 'Timetable of {time}. Without a newer one, guests see it until {until}.',
  },
  noTimetable: {
    de: 'Noch kein Fahrplan für diese Haltestellen. Gäste lesen, dass die Abfahrten gerade nicht verfügbar sind.',
    en: 'No timetable for these stops yet. Guests read that the departures are not available right now.',
  },
  checked: { de: 'Zuletzt nachgesehen: {time}', en: 'Last checked: {time}' },
  nightly: {
    de: 'Einen neuen holt die Box nachts von selbst.',
    en: 'The box fetches a new one by itself at night.',
  },
  retry: { de: 'Noch einmal laden', en: 'Load again' },
  'download-failed': {
    de: 'Der Fahrplan kommt aus dem Internet und ließ sich nicht laden. Prüfe, ob die Box Internet hat.',
    en: 'The timetable comes from the internet and could not be loaded. Check whether the box is online.',
  },
  'insufficient-space': {
    de: 'Auf der Box ist zu wenig Platz frei. Zum Laden braucht sie 1 GB.',
    en: 'There is too little free space on the box. It needs 1 GB for loading.',
  },
  'stop-missing': {
    de: 'Der neue Fahrplan kennt keine dieser Haltestellen. Suche sie noch einmal.',
    en: 'The new timetable knows none of these stops. Search for them again.',
  },
  failed: {
    de: 'Mit dem neuen Fahrplan stimmt etwas nicht. Die Box versucht es später noch einmal.',
    en: 'Something is wrong with the new timetable. The box tries again later.',
  },
} satisfies ModuleTexts;
