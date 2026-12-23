# Plan: Modulsystem (nach dem Feature löschen)

## Ansatz
- **Eine Quelle:** Das Backend-Modul deklariert Karten, Widgets und Einstellfelder (optionales SPI-Interface neben `LiveDataModule`). Der Host validiert, der Kiosk rendert, was er bekommt. Die `ModuleDefinition` im Frontend erhält nur optionale Zusätze: `widgets` (Schlüssel → Komponente, Höhe in rem, `LiveSource`), `parseParams`, `staysOpen` und an `LiveSource` `ready?(data)` neben dem vorhandenen `pending`.
- **Felder:** Name, Art (Schalter/eine/mehrere), Beschriftung de/en, bei „mehrere“ ein Hinweis de/en für „nichts gewählt“ (z. B. „Keine gewählt: alle“; kommt vom Modul, nicht vom Kern), feste Auswahl oder vom Modul zur Laufzeit geliefert (Eigennamen unübersetzt). Ein Feld darf `dependsOn` ein Einfachauswahl-Feld nennen; dann trägt jede Möglichkeit `for: [Werte]`, bei denen es sie gibt. So wechselt der Kiosk die Auswahl ohne Abruf, und der Host prüft dieselbe Liste. Keine Ketten, keine anderen Bedingungen. Werte sind immer Listen von Zeichenketten (Schalter: `["true"]` oder leer).
- **Speicher:** Karten und Widgets bleiben im Menü-Feature, weil die Abschaltsperre beide sehen muss. Gastwerte: eigene Tabelle je Aufenthalt und Widget (FK, Kaskade); „aktiver Aufenthalt“ kommt wie bei Sprache/Darstellung aus Token-Zimmer und Uhr. Kein Aufräumjob.
- Migrationen ab V13 (transit hat V12 an Ort und Stelle geändert, Stand f1793d4: Datenbanken mit altem V12 neu anlegen). Vertragsänderung → `./mvnw verify`, Client mit committen. Jeder Block läuft für sich.

## 1. Mock-ups (freigegeben; gilt für alle Blöcke: `docs/design/screens-inhouse/module-system.md`)
- [x] Hell/dunkel, 1024×768 und 1280×832: zwei Karten, Rahmen mit beiden Symbolen, Laden und „nicht verfügbar“ in Bereich und Widget, dazu das Widget ohne Inhalt, klar unterscheidbar und in gleicher Höhe, „Zurück“ im Bereich.
- [x] Spalte mit 1, 3 und 6 Widgets verschiedener Höhe, eines spaltenhoch mit eigener Liste: Scrollen, Einrasten, letztes Widget, Hinweis auf weitere, auch wenn die Höhen genau aufgehen; Rückkehr nach oben als Bewegung, 250 ms unabhängig vom Weg.
- [x] Rückseite nur mit „Fertig“, alle Feldarten, 3 und 40 Linien; gewachsen als oberes, mittleres, unteres Widget; Drehung als Bewegung; Hinweis auf der Vorderseite nach Fehler.
- [x] Spalte unter Offline-Pille und -Banner; 300 px (1280) bzw. 240 px (1024) Breite mit langen Zielnamen.
- [x] Ergebnis nach `docs/design/screens-inhouse/module-system.md`; Spaltenhinweise in `home.md` und `connection.md` ersetzen.

## 2. Rebase und Fehlerbehebung (Code ab hier erst nach Abschluss des transit-Zweigs)
- [ ] Rebase; Konflikte in `transit-departures.md` (unsere Fassung ist die von f1793d4 plus Widget; spätere Änderungen von dort übernehmen) und `tokens.md` (beide Seiten behalten). Lücken im Mock-up vorher schließen: Haltestellenzeile, Haltestellenfeld, Nachladen im Widget, 400 ms.
- [ ] Kiosk: fehlerhafte Karte einzeln weglassen, überzählige abschneiden. Server: leerer Text gilt beim Auflösen als fehlend (Karten, Menü, Unterkunft); Speichern verlangt die Hauptsprache.
- [ ] Tests: `{}`, leerer Text, Beschreibung nur auf Deutsch bei Zimmersprache Englisch → übriger Inhalt wird übernommen, kein Offline-Hinweis.

## 3. Laden im Kern
- [ ] `features/module-view/` rendert Komponente, Laden oder „nicht verfügbar“; Section-Host nutzt es. Nicht bereit und `pending` → Laden, nicht bereit und nicht `pending` → nicht verfügbar; ohne `ready` gilt „nicht pending“. Einmal bereit, bleibt die Komponente, auch wenn Inhalt oder Werte sich ändern und `live` neu bei `LIVE_WAITING` beginnt. Bei `pending` jede Antwort weitergeben und alle 5 s fragen, statt wie heute nach 3 Versuchen aufzugeben.
- [ ] Zeiten und Anzeige nur aus `core/modules/loading-spinner.component.ts` (`spinning`, `LOADING_DELAY_MS`, `LOADING_MIN_MS`, je 400 ms); im Widget `--size-spinner` überschreiben. Für das Nachladen im Modul gilt dieselbe Datei.
- [ ] `TransitLiveDto.loading`: gewählte Haltestellen ohne Daten und Loader läuft (nach dem Anstoßen, vor dem Lesen des Stands fragen). transit: `pending` = `loading`, `ready` = `asOf` da oder irgendeine Haltestelle hat Linien. Seine Anzeige an Ort und Stelle bleibt; ohne `asOf` unterscheidet sie jetzt „lädt“ und „nicht verfügbar“.
- [ ] Tests: Import läuft → Laden → Inhalt; Import gescheitert; keine Antwort und Erholung; Fehler nach Daten behält sie; Filter ohne Antwort bleibt bedienbar; erste Haltestelle lädt noch, zweite hat Daten → Bereich steht, Wechsel möglich; Haltestellen geändert, während der Bereich offen ist → kein Ladebildschirm.

## 4. Rückkehr zur Startseite
- [ ] Dienst in der Shell, Berührung startet neu, `staysOpen` hält an; setzt auch die nach Standby wiederhergestellte Adresse zurück. Ein Signal für die schon sichtbare Startseite nutzt Block 6. Tests: Einstellungen, Standby, Kopplung.

## 5. Karten aus Modulen
- [ ] SPI-Karten für info („Check-out“) und wlan, Texte mit Platzhaltern; die Deklaration hängt nicht am Modul-Inhalt (der Host läuft heute nur über gespeicherte Inhalte), ausgeliefert wird nach Auswahl und aktivem Bereich; `GET /api/manager/home-catalogue`; `ActionCardDto` wird `{module, card}`, Listenfolge = Reihenfolge; Gast-Vertrag bleibt gleich.
- [ ] V13: Karten mit Ziel wlan werden „Gäste-WLAN“ (je Ebene die erste), alle anderen gelöscht, auch die auf info; Texttabelle und Icon entfallen. „Check-out“ wählt die Migration nicht, das tut der Betreiber über die Manager-API. Ein Zimmer ohne verbleibende eigene Karte erbt die der Unterkunft. Dev-Seed wählt beide.
- [ ] Tests: Migration mit Altdaten, unbekannt/doppelt → 400, Modul ohne oder mit unlesbarem Inhalt → Karte da und führt auf den Platzhalter, inaktiver Bereich, werfendes Modul verliert nur seine Karten.

## 6. Widgets anzeigen
- [ ] V14 `widget_config` (Unterkunft/Zimmer, Reihenfolge, je Ebene jedes Widget einmal; keine Obergrenze in Vertrag oder DB, das Angebot begrenzt); Manager-GET/PUT für beide Ebenen mit Audit; Abschaltsperre erweitern; `home.widgets` im Gast-Inhalt; `GET /api/guest/widgets/{module}/{widget}/data`, gleicher 404 für alles nicht Gewählte. Menükonfiguration je Anfrage einmal laden.
- [ ] Neue Tokens aus `tokens.md` anlegen; Karten `--size-home-card` breit (`--size-panel` bleibt, andere Bereiche leiten davon ab), Spalte fest `--size-widget-col`, Abstand `--space-5`.
- [ ] Kiosk-Spalte: CSS `scroll-snap` (Start, zwingend), `max-height` = Spalte; Leerraum am Ende so berechnet, dass das erste Widget, ab dem der Rest ganz passt, oben einrasten kann; Streifen „n weitere“ und Auslauf als Hinweis (Maske auf dem Widget, nicht auf der Spalte: sonst fehlt der Weichzeichner). Innere Listen scrollen nur, wenn ihr Widget ganz sichtbar ist, und geben die Wischbewegung am Ende an die Spalte weiter.
- [ ] Rückkehr nach oben: eigene Animation von 250 ms (natives `smooth` hat keine), Einrasten so lange aus, Berührung der Spalte ignoriert; bei `prefers-reduced-motion` Sprung; steht sie oben, passiert nichts; aus einem anderen Bereich kommend ohne Animation.
- [ ] Leerzustand rendert der Kern, wenn der Menüeintrag keinen (lesbaren) Modul-Inhalt trägt: kein eigenes Feld im Vertrag, kein Abruf, kein Einstellungssymbol.
- [ ] Rahmen, Sprung; Live-Cache je Widget, Schlüssel enthält Inhalt und Werte; fehlendes `home.widgets` = leer; Spalte beginnt unter Pille bzw. Banner.
- [ ] transit-Widget: eine Haltestelle (bis Block 7 die erste) mit Namen; Board ohne Echtzeit in eigenem Cache; lädt sie noch, zeigt beim Öffnen der Kern „lädt“, nach einem Wechsel das Widget selbst; einige Fahrten Vorrat für kurze Ausfälle.
- [ ] Tests: Widget ohne Inhalt → Leerzustand ohne Abruf, Rest der Startseite steht, nach dem Pflegen erscheint der Inhalt ohne Neuladen; Rückkehr nach oben auch bei offener Rückseite (ab Block 7); Widget löst keinen Echtzeit-Abruf aus; fremdes Zimmer; alter Cache; unbekanntes oder defektes Widget lässt den Rest stehen; im Browser: Einrasten und letztes Widget bei verschiedenen Höhen.

## 7. Widget-Einstellungen
- [ ] V15 Startwerte und Gastwerte; `GET`/`PUT /api/guest/widgets/{module}/{widget}/settings` (nur Geräterolle, Zimmer aus Token, 409 ohne Aufenthalt). GET liefert Felder, Auswahl und geltende Werte. Beide 404, wenn das Widget nicht gewählt ist oder der Inhalt fehlt. PUT prüft Feld bekannt, Werte ⊆ Auswahl (abhängige: passend zum mitgeschickten Wert), Anzahl und Länge. Nichts davon loggen. Gastwerte in den ETag-Stempel.
- [ ] Geltende Werte je Feld: Gast, sonst Betreiber, sonst erste Möglichkeit (Einfachauswahl) bzw. keine; ein abhängiges Feld nimmt dieselbe Quelle wie sein bestimmendes. Gespeichertes bleibt dabei liegen.
- [ ] transit: Felder `stop` (Schlüssel wie im Gast-Inhalt: Hash aus Name und Lage, kein GTFS-Schlüssel) und `lines` mit `dependsOn: stop`, aus denselben Linien je Haltestelle wie `TransitLiveDto.stops`; erst filtern, dann auf 3 kürzen (das heutige Limit von 30 greift vor den Linien).
- [ ] Kiosk: Felder erst laden, dann drehen; „Fertig“ ohne Änderung schreibt nicht; Fehler oder 4 s ohne Antwort → Vorderseite, alte Werte, Hinweis. CSS-3D-Drehung (450 ms), `prefers-reduced-motion` → direkter Wechsel; abgewandte Seite und übrige Widgets `inert`. Höhe wächst bis Spaltenhöhe; währenddessen Einrasten und Scrollen aus, Spalte so gestellt, dass das Widget ganz sichtbar ist, danach wieder einrasten.
- [ ] Schließen läuft als genaue Umkehrung: dreht von 180° auf 0°, während das Widget schrumpft und die anderen zurückkehren; nach „Fertig“, nach Speicherfehler und nach 3 Minuten. Liegt die Rückseite in Ruhe ohne `transform`, erst ohne Übergang auf 180° stellen, sonst dreht nichts.
- [ ] Ein Abruf im Hintergrund setzt die Eingabe nicht zurück. `backdrop-filter` mit 3D auf dem Zielgerät prüfen.
- [ ] Übergabe beim Sprung (hier, weil das Widget bis dahin immer die Standard-Haltestelle zeigt; Block 8 baut darauf auf): Typen je Ziel in `core/modules/`, Transport im Router-State, `parseParams` prüft im Ziel die Form, die Komponente bekommt `params`. Die Widget-Definition erhält optional `jumpParams(values)`, denn das Symbol gehört dem Rahmen. transit gibt nur `stop` weiter; der Bereich beginnt mit dieser Haltestelle, unbekannte fallen wie heute auf die erste zurück. Gilt nur für diesen Aufruf, nicht beim nächsten Öffnen über die Seitenleiste.
- [ ] Tests zum Sprung: andere Haltestelle als die erste, ohne dass deren Abfahrten kurz erscheinen; entfernte Haltestelle; ungültige oder fehlende Angabe; danach kein „Zurück“; erneutes Öffnen über die Seitenleiste beginnt mit der ersten.
- [ ] Tests: neuer Aufenthalt, Umzug des Aufenthalts, entfallene Linie, Haltestelle vom Betreiber entfernt (Gastwert, Startwert, beide), Haltestellenwechsel mit teils/keinen gemeinsamen Linien und zurück, Linie passt nicht zur Haltestelle → 400, nur eine Haltestelle, unzulässige/zu große Werte, zwei Geräte, Laden und Speichern offline, Rückkehr nach 3 min dreht ungespeichert zurück, dann scrollt die Spalte, Fokus nie auf der Rückseite. Im Browser je Bild Winkel und Höhe aufzeichnen, beim Öffnen und bei allen drei Arten des Schließens: Zwischenwinkel zwischen 180° und 0° und Zwischenhöhen kommen vor, der Endzustand allein genügt nicht; bei wenig Bewegung keine.

## 8. Sprünge zwischen Modulen
- [ ] `<app-module-link>` in `core/modules/` auf der Übergabe aus Block 7; „Zurück“ über die Browser-Historie, nur nach diesen Sprüngen. Sichtbar, sobald das Ziel im Menü des Zimmers steht. Tests mit Testmodulen: Ziel inaktiv, Ziel ohne Inhalt → Platzhalter, ungültige Auswahl, Ziel lädt noch, Kette A→B→C.

## 9. Abschluss
- [ ] Im Browser messen (beide Größen, hell/dunkel); Modulvertrag in `frontend/CLAUDE.md` und `backend/CLAUDE.md`; in `backend/README.md` unter „Permanent stays“ ergänzen: Widget-Werte der Gäste bleiben dauerhaft und gehen späteren Startwerten vor; nur ein neu angelegter Aufenthalt beginnt wieder mit den Startwerten; „Check-out“ dort nicht wählen; Review; diese Datei löschen.
