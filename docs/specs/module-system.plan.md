# Plan: Modulsystem (nach dem Feature löschen)

## Ansatz
- **Eine Quelle:** Das Backend-Modul deklariert Karten, Widgets und Einstellfelder (optionales SPI-Interface neben `LiveDataModule`). Der Host validiert, der Kiosk rendert, was er bekommt. Die `ModuleDefinition` im Frontend erhält nur optionale Zusätze: `widgets` (Schlüssel → Komponente + `LiveSource`), `parseParams`, `staysOpen`; `LiveSource.pending` wird zu `readiness(data, now)`.
- **Felder:** Name, Art (Schalter/eine/mehrere), Beschriftung de/en, feste Auswahl oder vom Modul zur Laufzeit geliefert. Werte sind immer Listen von Zeichenketten (Schalter: `["true"]` oder leer).
- **Speicher:** Karten und Widgets bleiben im Menü-Feature, weil die Abschaltsperre beide sehen muss. Gastwerte: eigene Tabelle je Aufenthalt und Widget (FK, Kaskade); „aktiver Aufenthalt“ kommt wie bei Sprache/Darstellung aus Token-Zimmer und Uhr. Kein Aufräumjob.
- Migrationen ab V13 (V12 gehört zu transit; nach dem Rebase prüfen). Vertragsänderung → `./mvnw verify`, Client mit committen. Jeder Block läuft für sich.

## 1. Mock-ups (sofort möglich, kein App-Code; Freigabe durch den Besitzer)
- [ ] Hell/dunkel, 1024×768 und 1280×832: Spalte mit 1–3 Widgets, Rahmen mit beiden Symbolen, Laden und „nicht verfügbar“ in Bereich und Widget, „Zurück“ im Bereich.
- [ ] Rückseite mit allen Feldarten, 3 und 40 Linien, Speicherfehler; gewachsen als oberes, mittleres, unteres Widget; Drehung als Bewegung.
- [ ] Spalte unter Offline-Pille und -Banner; 220 px (1280) bzw. 176 px (1024) Breite mit langen Zielnamen prüfen.
- [ ] Ergebnis nach `docs/design/screens-inhouse/module-system.md`; Spaltenhinweise in `home.md` und `connection.md` ersetzen.

## 2. Rebase und Fehlerbehebung (Code ab hier erst nach Abschluss des transit-Zweigs)
- [ ] Rebase; Konflikte in `transit-departures.md` erwartet.
- [ ] Kiosk: fehlerhafte Karte einzeln weglassen, überzählige abschneiden. Server: leerer Text gilt beim Auflösen als fehlend (Karten, Menü, Unterkunft); Speichern verlangt die Hauptsprache.
- [ ] Tests: `{}`, leerer Text, Beschreibung nur auf Deutsch bei Zimmersprache Englisch → übriger Inhalt wird übernommen, kein Offline-Hinweis.

## 3. Laden im Kern
- [ ] `features/module-view/` rendert Komponente, Laden oder „nicht verfügbar“; Section-Host nutzt es. `readiness` gilt für die ungefilterte Antwort, gefilterte bleiben Sache des Moduls (sonst verschwinden dessen Filter). Bei `loading` alle 5 s fragen, ohne Obergrenze.
- [ ] `TransitLiveDto.loading` aus dem Loader (nach dem Anstoßen, vor dem Lesen des Stands); transit verliert seine eigenen Zustände außer unter Filter.
- [ ] Tests: Import läuft → Laden → Inhalt; Import gescheitert; keine Antwort und Erholung; Fehler nach Daten behält sie; Filter ohne Antwort bleibt bedienbar.

## 4. Rückkehr zur Startseite
- [ ] Dienst in der Shell, Berührung startet neu, `staysOpen` hält an; setzt auch die nach Standby wiederhergestellte Adresse zurück. Tests: Einstellungen, Standby, Kopplung.

## 5. Karten aus Modulen
- [ ] SPI-Karten für info (2), wlan, transit, Texte mit Platzhaltern; `GET /api/manager/home-catalogue`; `ActionCardDto` wird `{module, card}`, Listenfolge = Reihenfolge; Gast-Vertrag bleibt gleich.
- [ ] V13: Karten auf info/wlan/transit der passenden Modulkarte zuordnen (info → „Wichtige Infos“), Doppelte und übrige löschen, Texttabelle und Icon entfernen; Dev-Seed anpassen.
- [ ] Tests: Migration mit Altdaten, unbekannt/doppelt → 400, Modul ohne Inhalt, werfendes Modul verliert nur seine Karten.

## 6. Widgets anzeigen
- [ ] V14 `widget_config` (Unterkunft/Zimmer, Reihenfolge); Manager-GET/PUT für beide Ebenen mit Audit; Abschaltsperre erweitern; `home.widgets` im Gast-Inhalt; `GET /api/guest/widgets/{module}/{widget}/data`, gleicher 404 für alles nicht Gewählte. Menükonfiguration je Anfrage einmal laden.
- [ ] Kiosk: Spalte, Rahmen, Sprung; Live-Cache je Widget, Schlüssel enthält Inhalt und Werte; fehlendes `home.widgets` = leer; Spalte beginnt unter Pille bzw. Banner.
- [ ] transit-Widget: Board ohne Echtzeit in eigenem Cache; einige Fahrten Vorrat für kurze Ausfälle.
- [ ] Tests: Widget löst keinen Echtzeit-Abruf aus; fremdes Zimmer; alter Cache; unbekanntes oder defektes Widget lässt den Rest stehen.

## 7. Widget-Einstellungen
- [ ] V15 Startwerte und Gastwerte; `GET`/`PUT /api/guest/widgets/{module}/{widget}/settings` (nur Geräterolle, Zimmer aus Token, 409 ohne Aufenthalt). GET liefert Felder, Auswahl, Start- und geltende Werte. PUT prüft Widget gewählt, Feld bekannt, Werte ⊆ Auswahl, Anzahl und Länge; Werte gleich Startwerten löschen den Gasteintrag. Nichts davon loggen. Gastwerte in den ETag-Stempel.
- [ ] transit: Linien der Haltestelle als Auswahl, erst filtern, dann auf 3 kürzen; ohne Fahrplan keine Auswahl.
- [ ] Kiosk: CSS-3D-Drehung, `prefers-reduced-motion` → direkter Wechsel; abgewandte Seite und übrige Widgets `inert`. Höhe wächst bis Spaltenhöhe, Spalte verschiebt sich, bis das Widget ganz sichtbar ist (oben nach unten, unten nach oben, Mitte nach Bedarf). Ein Abruf im Hintergrund setzt die Eingabe nicht zurück. `backdrop-filter` mit 3D auf dem Zielgerät prüfen.
- [ ] Tests: neuer Aufenthalt, Umzug des Aufenthalts, abgewählte Linie, unzulässige/zu große Werte, zwei Geräte, Speichern offline, Rückkehr nach 3 min schließt ungespeichert, Fokus nie auf der Rückseite.

## 8. Sprünge
- [ ] `core/modules/`: Typen je Ziel und `<app-module-link>`; Übergabe im Router-State, `parseParams` prüft im Ziel, Zurück über die Browser-Historie. Tests mit Testmodulen: Ziel inaktiv, ungültige Auswahl, Ziel lädt noch, Kette A→B→C.

## 9. Abschluss
- [ ] Im Browser messen (beide Größen, hell/dunkel); Modulvertrag in `frontend/CLAUDE.md` und `backend/CLAUDE.md`; Hinweis Daueraufenthalt in `backend/README.md`; Review; diese Datei löschen.
