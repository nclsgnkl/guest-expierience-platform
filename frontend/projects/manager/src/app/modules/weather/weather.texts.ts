import type { ModuleTexts } from '../../core/modules/module-api';

export const WEATHER_TEXTS = {
  intro: {
    de: 'Gäste sehen die Vorhersage des Deutschen Wetterdienstes für eine Station in eurer Nähe.',
    en: 'Guests see the forecast of the German weather service (Deutscher Wetterdienst) for a station near you.',
  },
  station: { de: 'Station', en: 'Station' },
  noStation: {
    de: 'Noch keine gewählt. Solange das so ist, sehen Gäste eine Platzhalterseite.',
    en: 'None chosen yet. As long as that is so, guests see a placeholder page.',
  },
  stationMissing: {
    de: 'Suche eine Station und wähle sie.',
    en: 'Search for a station and choose it.',
  },
  elevation: { de: '{metres} m über dem Meer', en: '{metres} m above sea level' },
  distance: { de: '{kilometres} km entfernt', en: '{kilometres} km away' },
  remove: { de: 'Entfernen', en: 'Remove' },
  choose: { de: 'Wählen', en: 'Choose' },
  chooseStation: { de: '{station} wählen', en: 'Choose {station}' },
  chosen: { de: 'Gewählt', en: 'Chosen' },
  search: { de: 'Station suchen', en: 'Search for a station' },
  searchOther: { de: 'Andere Station suchen', en: 'Search for another station' },
  searchNote: {
    de: 'Nach dem Ort oder nach Koordinaten, zum Beispiel 49.01, 12.10. Mit Koordinaten kommen die nächsten zuerst.',
    en: 'By the name of the place or by coordinates, for example 49.01, 12.10. With coordinates the nearest come first.',
  },
  height: {
    de: 'Achte auf die Höhe: Die nächste Station kann auf einem Berg liegen, und dort ist das Wetter anders.',
    en: 'Mind the elevation: the nearest station may lie on a mountain, where the weather is different.',
  },
  searchOffline: {
    de: 'Die Liste der Stationen kommt aus dem Internet, und die Box konnte sie nicht laden. Prüfe, ob die Box Internet hat. Was gespeichert ist, bleibt und lässt sich ändern.',
    en: 'The list of stations comes from the internet, and the box could not load it. Check whether the box is online. What is saved stays and can be changed.',
  },
  place: { de: 'Ort auf dem Bildschirm', en: 'Place on the screen' },
  placeNote: {
    de: 'So lesen ihn die Gäste, in beiden Sprachen. Höchstens {max} Zeichen.',
    en: 'As guests read it, in both languages. At most {max} characters.',
  },
  placeMissing: {
    de: 'Gib den Ort ein, den Gäste lesen sollen.',
    en: 'Enter the place that guests should read.',
  },
  forecast: { de: 'Vorhersage', en: 'Forecast' },
  loading: {
    de: 'Die Box lädt die Vorhersage. Das dauert meist nur ein paar Sekunden.',
    en: 'The box is loading the forecast. This usually takes only a few seconds.',
  },
  afterSaving: {
    de: 'Nach dem Speichern lädt die Box die Vorhersage dieser Station.',
    en: 'After saving, the box loads the forecast of this station.',
  },
  issued: {
    de: 'Vorhersage vom {time}. Ohne eine neue sehen Gäste sie bis {until}.',
    en: 'Forecast of {time}. Without a newer one, guests see it until {until}.',
  },
  tooOld: {
    de: 'Die Vorhersage vom {time} ist zu alt. Gäste lesen, dass das Wetter gerade nicht verfügbar ist.',
    en: 'The forecast of {time} is too old. Guests read that the weather is not available right now.',
  },
  none: { de: 'Noch keine Vorhersage.', en: 'No forecast yet.' },
  checked: { de: 'Zuletzt abgerufen: {time}', en: 'Last asked for: {time}' },
  again: {
    de: 'Eine neue holt die Box von selbst, sobald jemand das Wetter ansieht, höchstens einmal je Stunde.',
    en: 'The box fetches a new one by itself as soon as somebody looks at the weather, at most once an hour.',
  },
  'download-failed': {
    de: 'Die Vorhersage kommt aus dem Internet und ließ sich nicht laden. Prüfe, ob die Box Internet hat. Sie versucht es wieder, sobald jemand das Wetter ansieht, frühestens nach 10 Minuten.',
    en: 'The forecast comes from the internet and could not be loaded. Check whether the box is online. It tries again as soon as somebody looks at the weather, after 10 minutes at the earliest.',
  },
  'station-unknown': {
    de: 'Für diese Station gibt es keine Vorhersage mehr. Wähle eine andere.',
    en: 'There is no forecast for this station any more. Choose another one.',
  },
  failed: {
    de: 'Mit der neuen Vorhersage stimmt etwas nicht. Die Box versucht es wieder, sobald jemand das Wetter ansieht, frühestens nach 10 Minuten.',
    en: 'Something is wrong with the new forecast. The box tries again as soon as somebody looks at the weather, after 10 minutes at the earliest.',
  },
} satisfies ModuleTexts;
