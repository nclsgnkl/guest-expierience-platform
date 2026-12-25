# Plan: Umgebung nur mit ausgewählten Orten (temporär, nach dem Feature löschen)

Keine neue Abhängigkeit, keine Infrastruktur. Erst beginnen, wenn die laufende Arbeit am Kiosk (Karte, Liniennamen, Sprünge) eingecheckt ist.

## Ansatz
- **Inhalt:** `additions` heißt `adoptedPlaces` (`{ place, extras? }`, `extras` jetzt freiwillig). `ownPlaces`, `signature`, `position`, `automaticUpdates` und die Grenze von zusammen 100 bleiben. `categories` und `hiddenPlaces` entfallen: Filter folgen aus den Orten, ihre Reihenfolge steht nur noch im Kiosk (`CATEGORIES`).
- **Alter Inhalt:** Migration `V21` benennt in `module_content` `additions` um und löscht die beiden anderen Felder, `schemaVersion` bleibt 1. So geht nichts verloren, und im Code steht nichts zum alten Format.
- **Gästedaten:** `places` sind nur übernommene und eigene, ohne Sortierung; die macht allein der Kiosk (empfohlene zuerst, dann nach Entfernung). `extras` und Bilder kommen direkt aus dem Inhalt. `categories` (Gästeansicht) und `loading` (laufende Daten) entfallen: Übernehmen kann man erst nach dem Laden. `loadedAt` nur, wenn es übernommene Orte gibt; sonst nennt der Kiosk ohne Karte keine Quelle.
- **Doppelte:** Das Zusammenfassen beim Einlesen (`KnownPlace.each`, `same_as`, `gone`) bleibt. Es zeigt jeden Ort in der Suche einmal und hält einen übernommenen aktuell, wenn OpenStreetMap ihn vom Punkt zum Gebäude macht. Alles danach entfällt: Ein eigener Ort ersetzt keinen mehr, Speichern lehnt nichts mehr ab. Was doppelt gewählt ist, steht doppelt da; `adopted` am Treffer beugt vor.
- **Suche:** `GET …/places?query=&category=`, mindestens eines davon, die 20 nächsten. Treffer nennen zusätzlich `hours`; `added` heißt `adopted`, `hidden` entfällt.
- **Übersicht:** `GET …/places/adopted` ersetzt `/vanished` und nennt jeden übernommenen Ort mit heutigen Angaben und `gone`; der Inhalt selbst kennt nur IDs. Gleiches Schema wie ein Treffer. Kennt die Box die ID nicht, fehlen Name und Angaben, `gone` ist wahr.
- **Laden** bleibt wöchentlich: Zeiten und Schließungen sind der Nutzen des Übernehmens, die Suche braucht alle Orte, und Abfragen einzelner Orte scheiden aus (siehe Entscheidungen der Spec). Die Regeln in `PlaceCategory` bleiben, sie halten die Suche nach Kategorie brauchbar.
- **Bleibt im Kiosk:** Gruppen auf der Karte samt Auffächern, die Regel für den ersten Ausschnitt, die Speichergrenze des Kerns. Alle drei helfen auch bei 100 Orten in einer Altstadt.

## Spec-Sätze (`surroundings.md`)
- **Ziel:** „Gäste finden in Liste und Karte eine kleine Auswahl guter Orte, die der Gastgeber getroffen hat, und sehen, wo sie einen Vorteil haben. Für die breite Suche nutzen sie Google Maps oder TripAdvisor.“
- „Es gelten „Empfehlungen“ …“ bis „… öffnet der Bereich mit „Bus & Bahn“.“ → „Es gelten „Alle“, „Empfehlungen“ oder eine oder mehrere Kategorien, in dieser Reihenfolge. Ein Filter fehlt, wenn er keinen Ort oder dieselben wie „Alle“ zeigt. Mehrere Kategorien zeigen alles, was zu einer von ihnen gehört. „Alle“ und „Empfehlungen“ gelten allein: Sie heben die Kategorien auf und umgekehrt. Der Bereich öffnet mit „Alle“; das gilt auch wieder, wenn der Gast die letzte Kategorie abwählt oder es keine Orte mehr dazu gibt. Sonst wechselt nur der Gast den Filter. Gewählte tragen einen Haken. Gibt es nur Haltestellen, öffnet der Bereich damit, ohne beides steht dort „Hier sind noch keine Orte eingetragen“.“
- „Der Betreiber wählt bis zu 6 Kategorien …“ → „Kategorien in fester Reihenfolge: Restaurants, Cafés, Bars, Sehenswürdigkeiten, Kultur, Natur & Aussicht, Baden, Wintersport, Familie, Einkaufen, Gesundheit.“
- **Orte des Betreibers**, die ersten drei Punkte → „Gäste sehen nur Orte, die der Betreiber ausgewählt hat, zusammen höchstens 100: Über die Manager-API übernimmt er Orte aus OpenStreetMap oder legt eigene mit Name, Kategorie, Koordinaten und wahlweise Adresse und Telefon an.“ · „Zum Übernehmen sucht er nach Namen, Kategorie oder beidem und erhält die 20 nächsten mit Adresse, Telefon, Zeiten und dem Hinweis, ob er sie schon übernommen hat. Name, Kategorie, Lage, Adresse, Telefon und Zeiten bleiben die aus OpenStreetMap und mit jedem Laden aktuell.“ · „Führt OpenStreetMap einen Ort doppelt (gleiche Kategorie, gleicher Name, höchstens 50 m entfernt), erscheint er in der Suche einmal. Was der Betreiber selbst doppelt wählt, steht doppelt da.“
- „Möglich sind je Ort …“ → „Je Ort sind möglich, aber nicht nötig: …“ (Rest unverändert).
- „Seine Orte stehen unter „Alle“ …“ → „Fehlt ein übernommener Ort in neuen Kartendaten, bleibt er mit den letzten Angaben stehen, und der Betreiber sieht einen Hinweis.“
- Haltestellen: „und zählt nicht zu den 6“ streichen.
- Kartendaten: „Daraus erscheinen je Kategorie die 150 nächsten …“ → „Die Suche kennt daraus Orte mit Namen bis mindestens 25 km; weiter entfernte legt der Betreiber selbst an.“ · „Vor dem ersten Laden …“ bis „… „gerade nicht verfügbar“.“ → „Vor dem ersten Laden kann er nur eigene Orte anlegen.“
- Quelle: „auch ohne Karte genannt“ → „auch ohne Karte genannt, sobald ein übernommener Ort dabei ist“.
- Entscheidungen: „Ergänzen statt überschreiben: …“ → „Angaben aus OpenStreetMap lassen sich nicht überschreiben: So bleiben sie mit jedem Laden aktuell.“ Neu: „Kein Schalter für alle Orte: Die Auswahl ist der Wert, die breite Suche können andere besser.“ · „Haltestellen fehlen unter „Alle“: Sie sind kein Tipp und stünden sonst zwischen den ausgewählten Orten.“

Unverändert: `module-content.md`, `offline-and-staleness.md`, README; sie sagen nichts über die Auswahl der Orte.

## Schritte
**Block 1: Box**
- [ ] Vertrag, API-Client, `V21`; Endpunkte `/categories` und `/vanished` entfernen, `/places/adopted` und `category` ergänzen; Angaben eines Orts `null` statt weggelassen, damit entfällt der Jackson-Zusatz dafür
- [ ] `Surroundings` auf Orte, Suche und Übersicht kürzen: ohne Zwischenspeicher, 150, 25 km, Ausblenden, Ersetzen und `requireEachPlaceOnce`. Ebenso weg: `isOwn` und die 150 m, `placesCalled`, die Vorgaben der Kategorien; `spots` und `spotsNamed` werden eine Abfrage
- [ ] `DevDataSeeder`: rund 12 erfundene eigene Orte in mindestens 7 Kategorien, drei davon eng beieinander, etwa ein Drittel empfohlen, einige ohne jede Ergänzung, die ferne Berghütte bleibt; ohne geladene Daten vollständig
- [ ] Kiosk nur so weit, dass er läuft: liest die Ansicht ohne `categories`, Filter in der Reihenfolge von `CATEGORIES`
- [ ] Tests: geladen, aber nicht gewählt → Gast sieht nichts; übernommen ohne Ergänzung; Kategorie wechselt mit neuen Daten; Punkt wird Gebäude; Ort verschwindet und kommt wieder; unbekannte ID; eigener neben übernommenem; Suche nach Name, Kategorie, beidem, keinem; Bild eines übernommenen Orts; Inhalt der alten Form übersteht `V21`

**Block 2: Kiosk**
- [ ] Filterregel und Start mit „Alle“; Text für den leeren Bereich (de/en: „No places have been added here yet“) statt „lädt“ und „gerade nicht verfügbar“
- [ ] Entfernen: Zeilen in Portionen, `loading`, `pending`, `ready`, „Weitere Orte werden geladen“ und die Tests dazu
- [ ] Tests: Start mit „Alle“, mit nur Haltestellen, mit nichts; alle, einige, keine empfohlen; nur eine Kategorie; mehrere Kategorien; Rücksprung aus „Abfahrten“ mit einem Filter, den es nicht mehr gibt
- [ ] Browser, 1024 × 768, de/en, hell/dunkel: 100 Orte in einer Altstadt, 30 davon empfohlen, alle mit Bild; Karte lesbar, Liste flüssig auf dem Zielgerät. Reicht das nicht, melden statt umbauen
- [ ] `screens-inhouse/surroundings.md`: Abweichung „opens with "Alle"“ und Zustand „those of the map data loading“ streichen, Reihenfolge der Filter und leeren Bereich anpassen; Plan löschen
