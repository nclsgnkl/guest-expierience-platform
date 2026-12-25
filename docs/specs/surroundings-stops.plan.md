# Plan: Mehrere Filter, Haltestellen und Linien in der Umgebung (temporär, nach dem Feature löschen)

Keine neue Abhängigkeit, keine Infrastruktur, keine Migration. Block 1 ist unabhängig vom Rest.

## Ansatz
- **SPI:** `PlacesModule<C>` mit `places(content)` → `List<OfferedPlace>(id, kind, name, lat, lon, routes)` (`kind` wählt das Symbol, `routes` sind Namen, hier die Linien) und `route(content, placeId, name)` → `OfferedRoute(points(name, lat, lon, only), legs, ends, varies)`, beide Richtungen in einem Bild: `points` in Listenfolge, `only` nennt die Endstation, wenn nur eine Richtung dort hält, `legs` und `ends` verweisen auf `points`. `LiveDataModule.liveData` bekommt als dritten Parameter `RoomPlaces` mit beidem. Der Host füllt ihn nur aus den im Zimmer aktiven Modulen (`guestActiveKeys`); ein fehlerhafter Anbieter fehlt allein.
- **Haltestellen:** nur die gespeicherten, aus dem Inhalt von `transit`, `id` = `TimetableStore.key`. In `UmgebungLiveDto` eine eigene Liste `stops`, nicht unter `places`: „Alle“ und Zählung bleiben unberührt. `places` startet kein Laden.
- **Linien und Verkehrsmittel** aus demselben `Board` ohne Echtzeit wie in „Abfahrten“, höchstens stündlich neu. Nur aus dem schon eingelesenen Fahrplan: Fehlt er im Speicher (Neustart, neuer Stand), liest ihn ein eigener Thread ein; bis dahin fehlen Linien, die Umgebung wartet nie darauf.
- **Linienweg:** Der Import behält jede Fahrt, die an einer gespeicherten Haltestelle hält, mit allen Halten und Positionen; das genügt. `shapes.txt` gibt es im Feed nicht (Zip-Verzeichnis vom 19.12.2026: neun Dateien ohne sie), also gerade Verbindungen.
- **Welcher Weg** (rechnet `transit`; die `direction_id` liest der Import nicht): alle Fahrten der Linie, die in den kommenden Tagen hier halten, auch endende. Kurzfahrten, deren Weg ganz in einem längeren liegt, zählen zu diesem. Der häufigste Weg ist die eine Richtung; die andere ist der häufigste, der die gemeinsamen Halte überwiegend umgekehrt anfährt. Andere Wege (Äste) entfallen und setzen `varies`.
- **Ein Bild daraus:** Halte derselben Station oder gleichen Namens bis 500 m sind einer (Regel aus `GtfsStops`). Den Rückweg umdrehen und an den gemeinsamen Halten in den Hinweg einfügen (längste gemeinsame Folge); dazwischen erst die nur im Hinweg, dann die nur im Rückweg bedienten. `legs` sind die Verbindungen beider Wege, jede einmal, auch wenn eine Fahrt sie zweimal nutzt. `ends` sind Anfang und Ende beider Wege, gleiche einmal: meist zwei, bei einer Ringlinie einer.
- **Abruf:** erst beim Antippen über das vorhandene `narrow` (`{ stop, line }`). Die Antwort ist die normale plus `route`.
- **Sprung:** `JumpParams.transit` = `{ stops: string[] }` (auch aus dem Widget), `JumpParams.umgebung` = `{ stops: string[]; filters?: string[] }`; `filters` nur für „Zurück“. Unbekannte Schlüssel zählen nicht; bleibt keiner, öffnet der Bereich normal.
- **Rückkehr (Kern):** `<app-module-link>` bekommt `here`, die `JumpParams` des eigenen Bereichs, und schreibt sie vor dem Sprung per `Location.replaceState` in den aktuellen Verlaufseintrag (übrigen State und `back` behalten). `Jump` merkt sich `from`; ist das Ziel `from`, wird mit `replaceUrl` und `back: false` navigiert: keine Kette.

## Spec-Sätze
**`surroundings.md`**
- Block 1, den Punkt „Es gilt immer ein Filter …“ bis „dann gilt „Alle““ ersetzen: „Es gelten „Empfehlungen“, „Alle“ oder eine oder mehrere Kategorien; ein Filter ohne Orte fehlt. Mehrere Kategorien zeigen alles, was zu einer von ihnen gehört. „Empfehlungen“ und „Alle“ gelten allein: Sie heben die Kategorien auf und umgekehrt. Der Bereich öffnet mit „Empfehlungen“, ohne solche mit „Alle“; das gilt auch wieder, wenn der Gast die letzte Kategorie abwählt oder es keine Orte mehr dazu gibt. Sonst wechselt nur der Gast den Filter. Gewählte tragen einen Haken.“
- Block 3: „Gibt es nur Haltestellen, öffnet der Bereich mit „Bus & Bahn“. Passen die Filter nicht nebeneinander, lassen sie sich seitlich wischen: Ein weicher Rand zeigt, wo weitere folgen, der gewählte rückt ganz ins Bild.“
- Blöcke 3 und 4, neuer Abschnitt **Haltestellen** nach „Orte des Betreibers“:
  - „„Bus & Bahn“ zeigt die in „Abfahrten“ gespeicherten Haltestellen, egal wie weit entfernt, solange dieser Bereich im Zimmer aktiv ist. Der Filter steht nach den Kategorien, verhält sich wie eine und zählt nicht zu den 6. Unter „Alle“ stehen Haltestellen nicht.“
  - „Eine Haltestelle zeigt Name, Entfernung, den QR-Code ihrer Stelle und „Abfahrten ansehen“, bei gültigem Fahrplan auch ihre Linien und das Symbol ihres Verkehrsmittels, bei mehreren das der Bahn. Sind Haltestellen oder ein Linienweg zu sehen, ist auch gtfs.de als Quelle genannt.“
  - „Aus „Abfahrten“ öffnet der Bereich mit „Bus & Bahn“: bei einer gewählten Haltestelle ist sie offen, bei mehreren keine, und die Karte zeigt anfangs die Unterkunft und alle gewählten.“
  - „Antippen einer Linie zeigt ihren Weg in beiden Richtungen zugleich: auf der Karte nur ihre Halte, deren Verbindung und die Unterkunft, an jeder Endstation eine Marke mit Namen. Wo sich Hin- und Rückweg unterscheiden, sind beide gezeichnet. Die übrigen Halte sind kleine Punkte, ihr Name steht da, wenn Platz ist oder der Gast sie antippt.“
  - „Links stehen die Halte in einer Liste von Endstation zu Endstation, die Haltestelle hervorgehoben. Hält die Linie irgendwo nur in einer Richtung, steht dort „nur Richtung <Endstation>“. Eine Ringlinie hat nur eine Marke, und ihre Liste endet, wo sie beginnt; statt „nur Richtung …“ heißt es dort „nur in einer Richtung“. „Zur Haltestelle“ führt zurück, auch von der vergrößerten Karte.“
  - „Je Richtung gilt der häufigste Weg der kommenden Tage; weichen einzelne Fahrten ab, steht das dabei. Hält die Linie an der Haltestelle selbst nur in einer Richtung, ist nur diese zu sehen und das gesagt. Die Halte sind gerade und gestrichelt verbunden, mit dem Hinweis „Verbindung schematisch, nicht der genaue Fahrweg“.“
  - „Die Karte zeigt anfangs den ganzen Weg, auch einen langen, und die Unterkunft, wenn sie höchstens 25 km davon entfernt liegt.“
  - „Der Weg lädt erst beim Antippen und zeigt das an Ort und Stelle; geht es nicht, heißt es „gerade nicht verfügbar“. Ohne Box sind die Linien gesperrt, ein offener Weg bleibt stehen.“
- „Nach dem Verlassen gelten wieder …“ ergänzen: „Nur „Zurück“ aus „Abfahrten“ öffnet wieder die Haltestelle mit den Filtern von vorher.“
- Kartendaten: „Vor dem ersten Laden stehen nur seine Orte und die Haltestellen da; ohne beides lädt …“ und „gesperrt ist nichts“ → „gesperrt sind nur die Linien der Haltestellen“.
- Nicht enthalten: „Haltestellen“ → „weitere Haltestellen, genauer Fahrweg, Abfahrtszeiten am Linienweg, Notiz, Vorteil und Empfehlung an Haltestellen“.
- Entscheidungen: „Haltestellen kommen aus dem Fahrplan, nicht aus OpenStreetMap: So gehört jede sicher zu ihren Abfahrten.“

**`transit-departures.md`** (Block 3)
- Nach dem Punkt zur Überschrift: „Daneben zeigt „In der Umgebung zeigen“ die gewählten Haltestellen im Bereich „Umgebung“; ist er im Zimmer nicht aktiv oder nicht eingerichtet, fehlt der Knopf. „Zurück“ bringt die Auswahl der Haltestellen wieder; Linie, Richtung und Startzeit beginnen neu.“
- „Beim Verlassen gilt wieder die erste.“ → „Beim Verlassen gilt wieder die erste, außer nach „Zurück“.“
- „auch der Sprung aus dem Widget öffnet …“ → „auch jeder Sprung hierher und „Zurück“ öffnen dann die Grundansicht.“ · Nicht enthalten: „Karte“ → „eigene Karte“.

**`module-system.md`** (Block 3)
- „„Zurück“ führt ins Ausgangsmodul“ ergänzen: „und öffnet dort wieder, was offen war, soweit das Modul es angibt. Führt ein Sprung dorthin, woher der Gast gerade kam, zeigt das Ziel die neue Auswahl ohne „Zurück“: So entsteht keine Kette.“
- Nach „… führen Karten und Sprünge auf seinen Platzhalter“: „ein Sprung, der etwas Bestimmtes zeigen soll, fehlt dann“.
- Neu unter „Sprünge und Rückkehr“: „Ein Modul kann Orte und Wege anbieten, die ein anderes auf seiner Karte zeigt, solange beide im Zimmer aktiv sind.“

## Schritte
**Block 1: Mehrere Filter (Kiosk; Vorschlag, vom Nutzer noch zu bestätigen)**
- [ ] Auswahl als Menge; Haken in der Kachel ohne Größenänderung, `aria-pressed` je Kachel. Jeder Wechsel: Liste von oben, offener Ort zu, erste Kartenansicht mit den nächsten Orten aller gewählten
- [ ] Tests: hinzunehmen, abwählen, letzte abwählen, „Alle“ und „Empfehlungen“ allein, eine von zwei Kategorien verliert ihre Orte, neue Antwort ändert nichts

**Block 2: Box**
- [ ] SPI und Host, `transit` bietet Haltestellen und Wege an, `umgebung` liefert `stops` und `route`; Vertrag, API-Client; eine Zeile zu `PlacesModule` in `backend/CLAUDE.md` (vom Nutzer erlaubt)
- [ ] Tests: `transit` im Zimmer aus (auch für Wege), nicht eingerichtet, Anbieter wirft; Fahrplan fehlt, wird eingelesen, abgelaufen; unbekannte Haltestelle oder Linie. Wege: Einbahnstück, Schleife am Ende, Kurzfahrt häufiger als die lange, Ast, Ringlinie in einer und in beiden Richtungen, nur eine Richtung, Haltestelle ist Endstation, zwei gleichnamige Linien, Halt ohne Position (nur in der Liste)

**Block 3: Kiosk, Haltestellen und Sprünge**
- [ ] Filter „Bus & Bahn“ / „Bus & train“ (`Bus`), Zeile, Ort, Pins (`Bus`, `Tram`, `Subway`, `Train`, `Boat`, `CableCar`, sonst `MapPin`), Quellenzeile; Leiste wischbar, Kacheln gleich groß, der weiche Rand darf ihr Glas nicht verändern
- [ ] Kern: `here`, `from`, Link fehlt auf Wunsch bei Ziel ohne Inhalt; beide Knöpfe, der in „Abfahrten“ rechts neben dem Haltestellennamen. Der Ausschnitt mehrerer Haltestellen gilt bis zum Filterwechsel oder „Zur Unterkunft“. Fehlt eine in der gespeicherten Antwort, die erste frische abwarten
- [ ] Tests: Antwort ohne `stops`, nur Haltestellen, Filter verschwindet; über den echten Verlauf: eine, mehrere, unbekannte, Zurück in beide Richtungen, Hin und Her, danach normal, neuer Gast, ohne Karte, Box nicht erreichbar. Browser: 1024 × 768, 1280 × 800, de/en, hell/dunkel

**Block 4: Kiosk, Linienweg**
- [ ] Linien als Knöpfe im Ort; Tafel mit Linie und Halten (rollt zur Haltestelle); Karte klein und vergrößert, dort mit Infokarte; ein Filterwechsel schließt den Weg
- [ ] Endmarken über `arrange` um Unterkunft und Haltestelle herum stellen, der Name wird mitgeprüft: höchstens zwei Zeilen, dann „…“ (ganz in der Liste). Sie haben Vorrang vor allen anderen Namen; der Name der gewählten Haltestelle entfällt auf der kleinen Karte, wenn er stört. Ist sie selbst Endstation, trägt ihre Marke den Namen
- [ ] Tests: lädt, scheitert, Box fällt vorher und währenddessen aus, Fahrplan wechselt, ohne Karte. Browser, kleine Karte bei 1024 × 768: Stadtbus mit Einbahnstück, lange Regionallinie, Ringlinie, Endstation neben der Unterkunft, sehr lange Namen
- [ ] Design-Dokumente `surroundings.md` und `transit.md` anpassen, Plan löschen
