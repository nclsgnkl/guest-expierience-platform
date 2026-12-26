import type { ModuleTexts } from '../../core/modules/module-api';

export type SurroundingsText = keyof typeof SURROUNDINGS_TEXTS;

export const SURROUNDINGS_TEXTS = {
  intro: {
    de: 'Gäste sehen in Liste und Karte nur die Orte, die du hier auswählst.',
    en: 'In the list and on the map guests see only the places you choose here.',
  },

  restaurants: { de: 'Restaurant', en: 'Restaurant' },
  cafes: { de: 'Café', en: 'Café' },
  bars: { de: 'Bar', en: 'Bar' },
  sights: { de: 'Sehenswürdigkeit', en: 'Sight' },
  culture: { de: 'Kultur', en: 'Culture' },
  nature: { de: 'Natur & Aussicht', en: 'Nature & views' },
  swimming: { de: 'Baden', en: 'Swimming' },
  winter: { de: 'Wintersport', en: 'Winter sports' },
  family: { de: 'Familie', en: 'Family' },
  shopping: { de: 'Einkaufen', en: 'Shopping' },
  health: { de: 'Gesundheit', en: 'Health' },

  metres: { de: '{count} m', en: '{count} m' },
  kilometres: { de: '{count} km', en: '{count} km' },

  // the position
  base: { de: 'Lage und Kartendaten', en: 'Location and map data' },
  position: { de: 'Lage der Unterkunft', en: 'Location of the property' },
  positionNote: {
    de: 'Füge Koordinaten oder einen Kartenlink ein. So geht es am PC: In Google Maps mit der rechten Maustaste auf das Haus klicken, dann oben auf die beiden Zahlen. Sie sind damit kopiert.',
    en: 'Paste coordinates or a map link. On a PC: right-click the house in Google Maps, then click the two numbers at the top. That copies them.',
  },
  positionStays: {
    de: 'Der Link wird nur hier gelesen und nirgends aufgerufen.',
    en: 'The link is only read here and never opened.',
  },
  positionMissing: {
    de: 'Hier fehlt eine Lage: Koordinaten oder ein Kartenlink.',
    en: 'A location is missing here: coordinates or a map link.',
  },
  unreadable: {
    de: 'Das sind keine Koordinaten und kein Kartenlink. So sehen Koordinaten aus: 49.0134, 12.1016',
    en: 'These are neither coordinates nor a map link. Coordinates look like this: 49.0134, 12.1016',
  },
  'short-link': {
    de: 'Dieser kurze Link nennt die Stelle nicht selbst. Öffne ihn im Browser, warte, bis die Karte da ist, und kopiere dann die Adresse aus der Adresszeile.',
    en: 'This short link does not contain the location itself. Open it in the browser, wait for the map, then copy the address from the address bar.',
  },
  'link-without': {
    de: 'In diesem Link stehen keine Koordinaten. Öffne ihn im Browser, klicke mit der rechten Maustaste auf die Stelle und kopiere die beiden Zahlen.',
    en: 'This link contains no coordinates. Open it in the browser, right-click the location and copy the two numbers.',
  },
  read: { de: 'Erkannt: {lat}, {lon}', en: 'Read as: {lat}, {lon}' },
  north: { de: '{degrees}° Nord', en: '{degrees}° north' },
  south: { de: '{degrees}° Süd', en: '{degrees}° south' },
  east: { de: '{degrees}° Ost', en: '{degrees}° east' },
  west: { de: '{degrees}° West', en: '{degrees}° west' },
  nearCity: { de: '{distance} {direction} von {city}', en: '{distance} {direction} of {city}' },
  inCity: { de: 'in {city}', en: 'in {city}' },
  n: { de: 'nördlich', en: 'north' },
  ne: { de: 'nordöstlich', en: 'north-east' },
  e: { de: 'östlich', en: 'east' },
  se: { de: 'südöstlich', en: 'south-east' },
  s: { de: 'südlich', en: 'south' },
  sw: { de: 'südwestlich', en: 'south-west' },
  w: { de: 'westlich', en: 'west' },
  nw: { de: 'nordwestlich', en: 'north-west' },
  farFromCities: {
    de: 'Das ist weit weg von jeder größeren Stadt. Stimmt die Lage?',
    en: 'This is far from any larger city. Is the location right?',
  },
  turned: {
    de: 'Vermutlich sind die beiden Zahlen vertauscht: Andersherum liegt die Stelle {place}.',
    en: 'The two numbers are probably the wrong way round: the other way it is {place}.',
  },
  turn: { de: 'Vertauschen', en: 'Swap them' },
  middle: {
    de: 'Der Link nennt nur die Mitte der Karte, nicht das Haus. Prüfe die Lage danach in der Vorschau.',
    en: 'The link only contains the middle of the map, not the house. Check the location in the preview afterwards.',
  },
  fromProperty: {
    de: '{distance} von der Unterkunft',
    en: '{distance} from the property',
  },
  beyondMap: {
    de: 'So weit weg hat die Karte nichts: Der Ort steht dort auf leerem Grund. Stimmt die Lage?',
    en: 'The map has nothing that far away: the place is on empty ground there. Is the location right?',
  },

  // what a new position means
  firstLoad: {
    de: 'Nach dem Speichern lädt die Box Karte und Orte der Umgebung, in Deutschland etwa 500 MB. Danach kannst du Orte suchen.',
    en: 'After saving, the box loads the map and the places around it, about 500 MB in Germany. Then you can search for places.',
  },
  firstLoadManual: {
    de: 'Automatisches Laden ist aus: Drücke nach dem Speichern „Jetzt laden“, dann kannst du Orte suchen.',
    en: 'Automatic loading is off: press “Load now” after saving, then you can search for places.',
  },
  moved: {
    de: '{distance} von der bisherigen Lage entfernt.',
    en: '{distance} from the location so far.',
  },
  movedNear: {
    de: 'Karte und Orte passen weiter, nur die Entfernungen ändern sich.',
    en: 'The map and the places still fit, only the distances change.',
  },
  movedFar: {
    de: 'Nach dem Speichern lädt die Box Karte und Orte neu, in Deutschland etwa 500 MB. Bis dahin sehen Gäste deine Orte ohne Karte, und die Suche kennt nur Orte um die bisherige Lage. Deine Orte bleiben.',
    en: 'After saving, the box loads the map and the places again, about 500 MB in Germany. Until then guests see your places without a map, and the search only knows places around the location so far. Your places stay.',
  },
  movedFarManual: {
    de: 'Karte und Orte gehören dann zur bisherigen Lage. Automatisches Laden ist aus: Drücke nach dem Speichern „Jetzt laden“. Bis dahin sehen Gäste deine Orte ohne Karte. Deine Orte bleiben.',
    en: 'The map and the places then belong to the location so far. Automatic loading is off: press “Load now” after saving. Until then guests see your places without a map. Your places stay.',
  },
  noPosition: {
    de: 'Ohne Lage sehen Gäste eine Platzhalterseite.',
    en: 'Without a location guests see a placeholder page.',
  },

  // the map data
  automatic: { de: 'Karte und Orte von selbst laden', en: 'Load the map and the places by itself' },
  automaticNote: {
    de: 'Wenn etwas fehlt sofort, sonst etwa einmal in der Woche nachts und nur, wenn es Neues gibt.',
    en: 'At once when something is missing, otherwise about once a week at night and only when there is something new.',
  },
  data: { de: 'Kartendaten', en: 'Map data' },
  loading: {
    de: 'Die Box lädt erst die Karte, dann die Orte. Das dauert einige Minuten; du kannst die Seite verlassen.',
    en: 'The box loads the map first, then the places. This takes a few minutes; you may leave the page.',
  },
  map: { de: 'Karte', en: 'Map' },
  places: { de: 'Orte', en: 'Places' },
  partLoading: { de: 'Wird geladen …', en: 'Loading …' },
  partNext: { de: 'Kommt nach der Karte.', en: 'Comes after the map.' },
  loadedAt: { de: 'Geladen {time}', en: 'Loaded {time}' },
  neverLoaded: { de: 'Noch nicht geladen', en: 'Not loaded yet' },
  checkedAt: { de: 'Zuletzt nachgesehen {time}', en: 'Last checked {time}' },
  otherPosition: { de: 'Gehört zur bisherigen Lage.', en: 'Belongs to the location so far.' },
  noSource: {
    de: 'Für Orte ist auf dieser Box keine Quelle eingestellt. Eigene Orte gehen trotzdem.',
    en: 'This box has no source for places. Your own places work all the same.',
  },
  'download-failed': {
    de: 'Laden gescheitert. Prüfe, ob die Box Internet hat.',
    en: 'Loading failed. Check whether the box is online.',
  },
  'insufficient-space': {
    de: 'Laden gescheitert: Auf der Box ist zu wenig Platz frei.',
    en: 'Loading failed: there is too little free space on the box.',
  },
  interrupted: {
    de: 'Laden unterbrochen, die Box wurde neu gestartet.',
    en: 'Loading was interrupted, the box was restarted.',
  },
  failed: {
    de: 'Laden gescheitert: Mit den neuen Daten stimmt etwas nicht.',
    en: 'Loading failed: something is wrong with the new data.',
  },
  keepsOld: { de: 'Das Bisherige gilt weiter.', en: 'What was there before still counts.' },
  retryAt: { de: 'Nächster Versuch {time}', en: 'Next attempt {time}' },
  noRetry: {
    de: 'Von selbst versucht es die Box nicht noch einmal: Automatisches Laden ist aus.',
    en: 'The box does not try again by itself: automatic loading is off.',
  },
  loadNow: { de: 'Jetzt laden', en: 'Load now' },
  loadNowNote: { de: 'Höchstens einmal in der Stunde.', en: 'At most once an hour.' },
  tooSoon: {
    de: 'Das geht nur einmal in der Stunde, wieder ab {time}.',
    en: 'This is possible once an hour, again from {time}.',
  },
  saveFirst: {
    de: 'Speichere erst die neue Lage.',
    en: 'Save the new location first.',
  },

  // the search
  add: { de: 'Ort hinzufügen', en: 'Add a place' },
  ownPlace: { de: 'Eigener Ort', en: 'Place of your own' },
  search: { de: 'Name suchen', en: 'Search by name' },
  category: { de: 'Kategorie', en: 'Category' },
  allCategories: { de: 'Alle Kategorien', en: 'All categories' },
  searchNote: {
    de: 'Nach Namen, Kategorie oder beidem. Es kommen die 20 nächsten.',
    en: 'By name, category or both. You get the 20 nearest.',
  },
  searchNeedsPosition: {
    de: 'Trage oben die Lage der Unterkunft ein und speichere sie. Danach kannst du hier Orte suchen.',
    en: 'Enter the location of the property above and save it. Then you can search for places here.',
  },
  searchNeedsPlaces: {
    de: 'Die Suche geht, sobald die Box die Orte geladen hat. Eigene Orte kannst du schon jetzt anlegen.',
    en: 'You can search as soon as the box has loaded the places. You can already add places of your own.',
  },
  searchWithoutPlaces: {
    de: 'Die Suche braucht die Orte aus dem Internet, und die Box hat sie noch nicht. Was damit ist, steht oben bei den Kartendaten. Eigene Orte kannst du trotzdem anlegen.',
    en: 'The search needs the places from the internet, and the box does not have them yet. See the map data above for the reason. You can add places of your own all the same.',
  },
  adopt: { de: 'Übernehmen', en: 'Add' },
  adoptPlace: { de: '{place} übernehmen', en: 'Add {place}' },
  added: { de: 'Schon dabei', en: 'Already added' },
  addedUnsaved: { de: 'Dabei, noch nicht gespeichert', en: 'Added, not saved yet' },
  full: {
    de: 'Mehr als {max} Orte passen nicht. Entferne erst einen anderen.',
    en: 'No more than {max} places fit. Remove another one first.',
  },
  tooMany: {
    de: 'Das sind {count} Orte, höchstens {max} passen. Entferne einige.',
    en: 'These are {count} places, at most {max} fit. Remove some.',
  },

  // the list
  yours: { de: 'Deine Orte', en: 'Your places' },
  count: { de: '{count} von höchstens {max}', en: '{count} of at most {max}' },
  none: {
    de: 'Noch keine. Solange das so ist, lesen Gäste, dass noch keine Orte eingetragen sind.',
    en: 'None yet. As long as that is so, guests read that there are no places yet.',
  },
  place: { de: 'Ort', en: 'Place' },
  distance: { de: 'Entfernung', en: 'Distance' },
  hints: { de: 'Hinweise', en: 'Notes' },
  edit: { de: 'Bearbeiten', en: 'Edit' },
  editPlace: { de: '{place} bearbeiten', en: 'Edit {place}' },
  recommended: { de: 'Empfehlung', en: 'Our tip' },
  partner: { de: 'Partner', en: 'Partner' },
  own: { de: 'Eigener Ort', en: 'Your own' },
  unsaved: { de: 'Noch nicht gespeichert', en: 'Not saved yet' },
  gone: { de: 'Fehlt in neuen Kartendaten', en: 'Missing in new map data' },
  goneSeen: {
    de: 'Gäste sehen ihn weiter mit den letzten Angaben.',
    en: 'Guests still see it with the last details.',
  },
  goneUnseen: {
    de: 'Gäste sehen ihn nicht: Die Box kennt ihn nicht.',
    en: 'Guests do not see it: the box does not know it.',
  },
  unknownPlace: { de: 'Unbekannter Ort ({place})', en: 'Unknown place ({place})' },
  factsLoading: { de: 'Wird geladen …', en: 'Loading …' },
  factsMissing: {
    de: 'Die Namen der übernommenen Orte ließen sich nicht laden.',
    en: 'The names of the added places could not be loaded.',
  },
  again: { de: 'Noch einmal versuchen', en: 'Try again' },
  benefitUntil: { de: '{offer} bis {day}', en: '{offer} until {day}' },
  benefitOver: { de: 'Vorteil abgelaufen: {day}', en: 'Benefit ended: {day}' },
  incomplete: { de: 'Angaben unvollständig', en: 'Details incomplete' },
  removed: { de: 'Werden beim Speichern entfernt: {places}', en: 'Removed on saving: {places}' },
  placesWrong: {
    de: 'Hier stimmt noch etwas nicht: {places}. Öffne „Bearbeiten“.',
    en: 'Something is not right yet: {places}. Open “Edit”.',
  },
  imageGone: {
    de: 'Ein Bild gibt es nicht mehr, bei: {places}. Entferne es dort und speichere noch einmal.',
    en: 'An image no longer exists, at: {places}. Remove it there and save again.',
  },
  clashes: {
    de: 'Das hat inzwischen auch jemand anderes geändert: {names}. Hier steht deine Fassung; Speichern ersetzt die andere.',
    en: 'Somebody else has changed this meanwhile, too: {names}. Your version is shown here; saving replaces the other one.',
  },

  signature: { de: 'Unterschrift', en: 'Signature' },
  signatureNote: {
    de: 'Steht unter jeder Notiz, zum Beispiel „Lisa & Tom“. Darf leer bleiben.',
    en: 'Stands below every note, for example “Lisa & Tom”. May stay empty.',
  },
  signatureText: { de: 'Unter jeder Notiz', en: 'Below every note' },

  // one place
  fromMap: {
    de: 'Diese Angaben kommen aus OpenStreetMap und bleiben von selbst aktuell. Ändern lassen sie sich hier nicht.',
    en: 'These details come from OpenStreetMap and stay up to date by themselves. They cannot be changed here.',
  },
  name: { de: 'Name', en: 'Name' },
  nameMissing: { de: 'Gib dem Ort einen Namen.', en: 'Give the place a name.' },
  chooseCategory: { de: 'Bitte wählen', en: 'Please choose' },
  categoryMissing: { de: 'Wähle eine Kategorie.', en: 'Choose a category.' },
  placePosition: { de: 'Lage', en: 'Location' },
  address: { de: 'Adresse (freiwillig)', en: 'Address (optional)' },
  phone: { de: 'Telefon (freiwillig)', en: 'Phone (optional)' },
  phoneWrong: {
    de: 'Nur Ziffern, Leerzeichen und + ( ) / . - gehen hier, mindestens 5 Zeichen.',
    en: 'Only digits, spaces and + ( ) / . - work here, at least 5 characters.',
  },
  extras: { de: 'Dein Tipp', en: 'Your tip' },
  note: { de: 'Notiz', en: 'Note' },
  recommendedNote: {
    de: 'Steht in der Liste ganz oben und fällt auf der Karte auf.',
    en: 'Stands at the top of the list and stands out on the map.',
  },
  partnerOf: { de: 'Partner der Unterkunft', en: 'Partner of the property' },
  images: { de: 'Bilder', en: 'Images' },
  imagesNote: {
    de: 'Höchstens {max}. Das erste steht auch in der Liste.',
    en: 'At most {max}. The first one also shows in the list.',
  },
  image: { de: 'Bild {number}', en: 'Image {number}' },
  addImage: { de: 'Bild hinzufügen', en: 'Add an image' },
  imageHint: {
    de: 'Am schönsten im Querformat.',
    en: 'Landscape format looks best.',
  },
  link: { de: 'Eigener Link (freiwillig)', en: 'Link of your own (optional)' },
  linkNote: {
    de: 'Ihn öffnet der QR-Code am Ort. Ohne Link öffnet er Google Maps.',
    en: 'The QR code of the place opens it. Without a link it opens Google Maps.',
  },
  linkWrong: {
    de: 'Das ist keine Internetadresse. So sieht eine aus: https://www.beispiel.de',
    en: 'This is no web address. One looks like this: https://www.example.com',
  },
  linkHttp: {
    de: 'Hier gehen nur Adressen mit https://. Versuche es mit „https“ statt „http“.',
    en: 'Only addresses with https:// work here. Try “https” instead of “http”.',
  },
  linkLong: {
    de: 'Diese Adresse ist zu lang, höchstens 500 Zeichen passen.',
    en: 'This address is too long, at most 500 characters fit.',
  },
  benefit: { de: 'Vorteil für Gäste', en: 'Benefit for guests' },
  benefitNote: {
    de: 'Bleibt alles leer, gibt es keinen.',
    en: 'If all of it stays empty, there is none.',
  },
  offer: { de: 'Angebot, zum Beispiel „10 % Rabatt“', en: 'Offer, for example “10 % off”' },
  redemption: {
    de: 'Einlösung, zum Beispiel „Zimmerkarte zeigen“',
    en: 'How to use it, for example “Show your room card”',
  },
  lastDay: { de: 'Letzter Tag (freiwillig)', en: 'Last day (optional)' },
  lastDayNote: {
    de: 'Danach sehen Gäste den Vorteil nicht mehr.',
    en: 'After it guests do not see the benefit any more.',
  },
  lastDayOver: {
    de: 'Dieser Tag ist vorbei: Gäste sehen den Vorteil nicht mehr.',
    en: 'This day is over: guests do not see the benefit any more.',
  },
  lastDayWrong: {
    de: 'Dieses Datum gibt es nicht. Schreibe es so: 31.01.2027',
    en: 'There is no such date. Write it like this: 31.01.2027',
  },
  take: { de: 'Übernehmen', en: 'Apply' },
  takeNote: {
    de: 'Gespeichert wird danach auf der Seite.',
    en: 'You save on the page afterwards.',
  },
  remove: { de: 'Aus deinen Orten entfernen', en: 'Remove from your places' },
  removeTitle: { de: '„{place}“ entfernen?', en: 'Remove “{place}”?' },
  removeText: {
    de: 'Notiz, Bilder und Vorteil gehen mit verloren, sobald du speicherst.',
    en: 'Its note, images and benefit are lost as well, as soon as you save.',
  },
  removeYes: { de: 'Entfernen', en: 'Remove' },
} satisfies ModuleTexts;
