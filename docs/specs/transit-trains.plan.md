# Plan: Regionalzüge in „Abfahrten“ (temporär, nach dem Feature löschen)

Keine neue Abhängigkeit, Infrastruktur, Migration oder Vertragsänderung; `compose.yaml` bleibt. Kiosk-Code bleibt unverändert.

## Ansatz
- **Eine Datei statt zwei:** Die Box lädt `https://download.gtfs.de/germany/free/latest.zip` („Germany Full“, 301 MB) statt `nv_free` (291 MB) und lässt beim Einlesen den Fernverkehr weg. Eine Gesamtdatei ohne Fernverkehr gibt es nicht.
- **Warum nicht `rv_free` daneben:** `route_id` und `service_id` bezeichnen dort anderes als in `nv_free` (alle 922 Routennummern doppelt belegt), Halte und Fahrten passen nur innerhalb desselben Stands zusammen. Nötig wären Migration, Stand und Fehler je Datei, eigene Schlüssel und das Zusammenführen der Bahnhöfe. So bleibt es bei einem Stand, ETag, Fehler und einer 30-Tage-Frist; „ohne Daten“ heißt dasselbe wie heute.
- **Fernverkehr erkennen:** Die Datei gibt jedem Zug `route_type` 2. Fernverkehr ist eine Route mit
  - Typ 101, 102 oder 105 (Quellen mit erweiterten Typen), oder
  - Typ 2 oder 100 und Betreiber genau `DB Fernverkehr AG`, oder
  - Typ 2 oder 100 und Linie `(ICE|IC|ECE|EC|EN|NJ|RJX|RJ|ES|TGV|TGD|THA|UEX|BTE|WS|LEO)( .*)?`, `FLX.*`, `8[234]` oder `90` (ganzer Name).

  Am Stand vom 19.12.2026 bleiben damit genau die 84.424 Fahrten aus `rv_free`. `IC17`, `IC35`, `IC56` und `IC87` ohne Leerzeichen („DB Fernverkehr (Codesharing)“) führt gtfs.de als Regionalverkehr; sie bleiben.
- **Bahnhof und Haltestelle:** Halte tragen in allen Dateien dieselbe Station. „Regensburg Hbf“ und „Regensburg Hauptbahnhof“ sind Steige derselben; die gespeicherte Haltestelle bekommt die Züge ohne Zutun. Rund die Hälfte der 8.072 Bahnhöfe ist eine eigene Station (Prüfening, „München Hbf (tief)“, „Bad Bevensen“ neben „Bad Bevensen Bahnhof“): Die Suche findet sie, der Betreiber speichert sie dazu. Nicht nach Nähe oder ähnlichem Namen raten.
- **Bestehende Boxen:** Der gespeicherte ETag passt nicht zur neuen Adresse, also lädt die nächste Nacht den neuen Stand; bis dahin gilt der alte. Eine gesetzte `GXP_TRANSIT_STATIC_URL` gilt weiter: Wer dort `nv_free` eingetragen hat, bekommt Züge erst, wenn er sie leert.
- **Echtzeit:** unverändert, gleiche Fahrt- und Haltnummern.
- **Kiosk:** Verkehrsmittel, Filter, Widget, Linienweg und Quellenzeile passen schon. `RB`, `RE` heißen „Regionalzug“, `S1` „S-Bahn“, alles andere (`MEX12`, `RS1`, `RB14a`) „Zug“; das bleibt so. Ein Gleis steht nie da, weil gtfs.de keines liefert.

## Spec-Sätze (`transit-departures.md`; `surroundings.md` bleibt)
- Nach dem ersten Punkt unter Verhalten: „- Enthalten sind Bus, Tram, U-Bahn, Fähre und die Züge des Regionalverkehrs samt S-Bahn. Führt der Fahrplan Bahnhof und Bushaltestelle als eine Station oder heißen sie gleich und liegen höchstens 500 m auseinander, sind sie eine Haltestelle; sonst speichert der Betreiber den Bahnhof eigens.“
- „Verkehrsmittel, Steig oder Gleis und Zeit in Ortszeit“ → „Verkehrsmittel, Steig oder Gleis, soweit der Fahrplan sie nennt, und Zeit in Ortszeit“
- Nicht enthalten: „Fernverkehr“ → „Fernzüge (ICE, IC, EC, Nachtzüge, Flixtrain und ähnliche)“
- Entscheidungen, neu: „- Was Fernverkehr ist, entscheidet die Box nach Betreiber und Linienname, weil der Fahrplan es nicht kennzeichnet. Im Zweifel zeigt sie den Zug, damit kein Regionalzug fehlt.“

## Schritte (ein Block, nur Box)
- [ ] Standardadresse in `TimetableLoader` und `%dev` in `application.properties` (Kommentar dort: ganz Deutschland, etwa 300 MB)
- [ ] `TimetableImport`: Betreibernamen aus `agency.txt` lesen (`agency_id` darf in beiden Tabellen fehlen), Fahrten auf Fernverkehrsrouten samt ihren Halten weglassen. Eine unbekannte Route bleibt wie heute `OTHER`
- [ ] Tests: RE, S-Bahn und `IC56` bleiben; `ICE 24`, `FLX10`, `83` der SNCF und `Sylt` der DB Fernverkehr AG fehlen; ÖBB-Zug `1` bleibt; Bus `90` und Bus `EC` bleiben; Typ 102 fehlt; ohne `agency_id`; ein Steig der Station, der anders heißt, bringt seine Züge zur gespeicherten Haltestelle; hält dort nur Fernverkehr, gibt es keine Abfahrten, aber keinen Fehler
- [ ] `backend/README.md`, Abschnitt Departures: Quelle, was weggelassen wird und wo die Regel steht, gesetzte Adresse, getrennt geführte Bahnhöfe
- [ ] Am echten Stand prüfen: Regensburg Hbf zeigt RB51 und RE50, keinen ICE, dazu die Busse; Dauer, Speicher und Datenbankgröße mit 3 und mit 8 belebten Haltestellen samt Hauptbahnhof messen und die Zahlen im README ersetzen. Grenzen (40.000 Fahrten, 1 Mio. Halte) nur anheben, wenn die Messung es verlangt und der Speicher reicht
- [ ] Im Browser, 1024 × 768: lange Linien („Weißeritztalbahn“, „Zugspitzbahn RB64“) und Ziele in Liste, Filter und Widget; Weg einer langen Regionallinie, sobald die Umgebung ihn zeigt. Auffälliges melden, nicht umbauen
- [ ] Spec-Sätze ersetzen, Plan löschen
