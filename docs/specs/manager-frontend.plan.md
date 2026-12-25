# Plan: Manager-Oberfläche

Nichts ist zum Bauen freigegeben, auch keine Abhängigkeit. Offene Punkte sind mit der Empfehlung eingeplant (Liste am Ende).

## Vorgehen
- Zweites Angular-Projekt `frontend/projects/manager` (Basis `/manage/`, eigene Größenbudgets, eigene `CLAUDE.md`) mit
  **Angular Material (O1)**. Ein Grenztest verbietet der Gäste-App Importe von Manager und Material. Kein `packages/ui`.
- Bereichseditoren je Modul in eigenem Ordner; nur eine Index-Datei nennt sie. Der Rahmen stellt Speicherleiste,
  de/en-Textfeld mit Platzhaltern, Bildauswahl und Fehleranzeige.
- Jedes PUT ersetzt alles: Die Seite schickt Felder, die sie nicht zeigt, unverändert mit. `If-Match` mit einem aus dem
  Inhalt berechneten ETag, geprüft in der Transaktion des Schreibens (keine Migration); ohne die Kopfzeile wie bisher.
  Seiten mit mehreren PUTs speichern nacheinander und lassen nur den gescheiterten Teil als ungespeichert stehen.
- Manager-Token nur im Speicher. Jede Anfrage verlängert die Sitzung, also keine Dauerabfragen: nur zeitlich begrenzt,
  solange Koppeln oder ein Laden läuft.
- Contract-first. Migrationen ab V23, Nummer erst bei Beginn der Scheibe; V22 gehört `feature/auto-appearance`.
- Scheiben 2, 4, 5 und 9 berühren die Darstellung oder brauchen Migrationen und **warten auf den Merge von
  `feature/auto-appearance`**. Scheibe 1 braucht beides nicht und kann vorher beginnen.
- Je Scheibe: erst freigegebenes Mockup, dann API, dann Oberfläche. Ein Navigationspunkt erscheint mit seiner Scheibe.
- Prüfung immer: `./mvnw verify`, `ng test` beider Projekte, echter Browser bei PC- und Handybreite, keine Anfrage ins
  Internet. „Prüfung“ unten nennt nur das Besondere.

## Scheiben

**1 Anmelden und Übersicht** – Nutzen: sehen, wer da ist und welcher Bildschirm sich nicht meldet
- [ ] Projekt, Maven-Profil, Auslieferung unter `/manage` samt Umleitung; CDK passend zu Material (betrifft die Gäste-App)
- [ ] CSP für beide Apps, Swagger (`/q`) ausgenommen; die Gäste-Karte braucht `worker-src blob:`
- [ ] Anmelden, Abmelden, eigenes Passwort, Ablaufwarnung, erneute Anmeldung über der Seite, de/en
- [ ] Rücksetz-Befehl auf der Box: Passwort nie als Argument oder Variable, beendet Sitzungen, wird protokolliert
- [ ] `If-Match`/412 und optionales `field` in Fehlerdetails, zuerst für Unterkunft, Zimmer, Aufenthalte
- [ ] Übersicht, nur lesend (Einrichtungshinweise kommen mit ihren Seiten); Anleitung für das Zertifikat am PC und Handy
- Prüfung: Kiosk samt Karte unter CSP unverändert; `/manage/x` neu laden; Passwort vergessen und zurücksetzen; fremder Stand → 412
- Doku: `specification.md` Entscheidungen 6, 17, 20, §3, §7, §8 (npm), §11 Nr. 3–4; `manager-auth.md`;
  `property-configuration.md` („gibt es noch nicht“); `backend/README.md` (Ausliefern, Aussperren)

**2 Aufenthalte** – Nutzen: Gästewechsel am Handy
- [ ] Migration: Startwerte getrennt von der Gastwahl (vorhandene Werte gelten als Gastwahl); Standarduhrzeiten der Unterkunft
- [ ] Gastwahl → Start des Aufenthalts → Zimmer → Unterkunft; Kiosk-Vertrag bleibt gleich
- [ ] Liste (Karten am Handy), Anlegen, Ändern, Beenden, Löschen, „ohne Abreise“ (9999-Regel aus der README)
- [ ] Seite Unterkunft, zunächst nur Uhrzeiten; Datumsadapter für deutsche Eingabe, Ortszeit der Unterkunft
- Prüfung: Gast stellt Englisch ein, Manager verlängert, es bleibt Englisch; „03.04.2026“ ist April; Sommerzeitwechsel;
  Browser in anderer Zeitzone; Überschneidung
- Doku: `appearance-and-language.md`, `property-configuration.md`; `backend/README.md` (Permanent stays); `specification.md` §5 Stay

**3 Zimmer & Bildschirme** – Nutzen: neues Tablet ohne Kommandozeile
- [ ] Zimmer anlegen, umbenennen, löschen; Hindernisse (Aufenthalte, Geräte) nennen und verlinken
- [ ] Koppeln mit Code, Warten bis zur Meldung, Umbenennen, Sperren; gesperrte ausblenden; Zertifikat für das Tablet
- Prüfung: echtes Tablet vom Handy aus koppeln; falscher, abgelaufener und schon benutzter Code
- Doku: `backend/README.md` (Pairing a kiosk)

**4 Vorschau** – Nutzen: Zimmer ansehen, ohne hinzugehen
- [ ] Kurzlebiges Vorschau-Token, an Zimmer und Sitzung gebunden, nur für Gast-Lesezugriffe; kein Gerät in der Liste
- [ ] Gäste-App im Vorschaumodus: Token per `postMessage` gleicher Herkunft, kein Speichern, kein Zugriff auf ein Kiosk-Token
- [ ] Rahmen am PC und verkleinert am Handy (`frame-src 'self'`); Beispielgast, vom Server gebildet
- Prüfung: Gast-PUTs mit Vorschau-Token abgelehnt; nach Abmelden tot; Kiosk im selben Browser bleibt gekoppelt
- Doku: `specification.md` §6 (Entwurfs-Vorschau); `kiosk-pairing-and-guest-api.md`; `backend/CLAUDE.md` (Rollen);
  `CLAUDE.md` (Zimmer nur aus dem Geräte-Token, O4)

**5 Begrüßung & Aussehen, Unterkunft, Bilder** – Nutzen: Bildschirm trägt Namen und Bild des Hauses
- [ ] Bilder mit Name, Datum, Verwendung, Vorschaubild (Migration); Auswahl am Einsatzort, Handyfotos als JPEG
- [ ] Texte samt Standby, Farben, Logo, Bild, Darstellungen; Name, Zeitzone, Sprachen
- [ ] Fällt eine Sprache oder Darstellung weg, fallen Startwerte darauf zurück, statt späteres Speichern zu verhindern
- Prüfung: zwei Seiten mit Unterkunftsdaten nacheinander speichern; iPhone-Foto; benutztes Bild löschen
- Doku: `property-configuration.md`

**6 Menü & Startseite** – vor den Bereichen, weil WLAN, Abfahrten und Wetter ab Werk aus sind
- [ ] Menü: an/aus, Reihenfolge, Name, Symbol; Hinweis, wo Gäste nur einen Platzhalter sehen (Smart Home, Services)
- [ ] Karten (höchstens 4) und Widgets mit Startwerten; Hindernisse beim Abschalten nennen und verlinken
- Prüfung: Bereich mit Karte im Zimmer abschalten; Widget ohne eingerichteten Bereich
- Doku: keine, das Verhalten ändert sich nicht

**7 Hausinfos, WLAN, Wetter, Abfahrten** – Nutzen: vier Bereiche ohne Swagger
- [ ] Hausinfos und WLAN: Zeilen sortieren, Passwort verdeckt; unlesbarer Inhalt (409) → neu beginnen
- [ ] Wetter und Abfahrten: Suche, Auswahl, Stand und Fehler, erstes Laden abwarten; `If-Match` je Modul
- Prüfung: ohne Internet; Umlaute und Leerzeichen im WLAN; kein Passwort in Log oder Adresse
- Doku: `module-content.md` („Keine Manager-Oberfläche“, „über die Manager-API“); ebenso `weather.md`,
  `transit-departures.md`; `backend/README.md` (Einrichten)

**8 Umgebung** – Nutzen: Tipps mit Bild und Vorteil
- [ ] Lage per eingefügten Koordinaten oder Kartenlink (keine Ortssuche: die Box kennt vorher keine Orte); Laden mit Stand
- [ ] Orte suchen und übernehmen, eigene anlegen; Notiz, Bilder, Empfehlung, Vorteil; Hinweis auf fehlende Orte
- Prüfung: frische Box bis zum ersten sichtbaren Ort; 100 Orte; ohne Internet
- Doku: `surroundings.md`; `backend/README.md`

**9 Abweichungen je Zimmer** – Nutzen: Suite anders als Standardzimmer
- [ ] „Hier keine Karten/Widgets“ als eigene Angabe (Migration); bisher heißt leer „wie das Haus“
- [ ] Abschnitt „Abweichungen“, „Zurück zum Hausstandard“, Zähler auf Hausseiten; bei nur einem Zimmer verborgen
- Prüfung: Hausstandard ändern, abweichendes Zimmer bleibt; Zurücksetzen folgt dem Haus
- Doku: `module-system.md` (Auswahl des Zimmers); `module-content.md` (Entscheidung „je Zimmer oder Aufenthalt“)

**10 Protokoll und Abschluss** – Nutzen: nachsehen, wer was wann geändert hat
- [ ] Protokoll seitenweise in verständlichen Worten, nur Feldnamen, nie Werte
- [ ] Swagger ab Werk aus; Bedienung per Tastatur und Vorleser
- Prüfung: eine Unterkunft von der frischen Box bis zum fertigen Bildschirm nur über die Oberfläche
- Doku: `module-content.md` (beide Swagger-Sätze); `backend/README.md`; danach „Geplant“ und diesen Plan entfernen

## Vorschlag: Konfigurationsebenen (O2)
Regel: Das Haus setzt den Standard, ein Zimmer weicht nur ab, wo sich Zimmer wirklich unterscheiden, ein Aufenthalt enthält
nur Angaben zum Besuch. Die Grenze verläuft also nicht zwischen Kern und Modulen: Einstellungen am Aufenthalt verschwänden
mit ihm, wären alle paar Tage neu zu machen, und ein Kalender liefert sie nicht. Das entspricht Entscheidung 2 in `specification.md`.

| Was | v1 | später |
|---|---|---|
| Name, Zeitzone, Farben, Logo, Texte, Sprachen, Uhrzeiten | Haus | Haus |
| Bild, Startsprache, Startdarstellung, Menü, Karten, Widgets | Haus, Zimmer | gleich |
| Hausinfos, Wetter, Abfahrten, Umgebung | Haus | Haus |
| WLAN | Haus | Zimmer, falls es eigene Netze gibt |
| Smart Home | – | Zimmer |
| Gastname, Zeitraum, Startsprache und -darstellung | Aufenthalt | dazu Türcode, Kalenderquelle |

## Offen für den Eigentümer
- **O1** Angular Material aufnehmen, CDK heben? *Ja.* UI5 lädt ohne Konfiguration aus dem Internet, PrimeNG ist kommerziell.
- **O2** Ebenen wie oben? *Ja.* Dazu: Haben Zimmer je ein eigenes WLAN? *Nein annehmen.*
- **O3** Vorschau eines leeren Zimmers mit Beispielgast? *Ja*, nie gespeichert.
- **O4** Projektregel „Zimmer nur aus dem Geräte-Token“ um das Vorschau-Token ergänzen? *Ja*, sonst keine echte Vorschau.
- **O5** Standarduhrzeiten der Unterkunft? *Ja, Anreise 15:00, Abreise 11:00* als Startwert.
- **O6** Speichern ablehnen, wenn jemand dazwischen gespeichert hat? *Ja*, Eingabe bleibt.
- **O7** Passwort vergessen: Befehl auf der Box? *Ja*, vor dem ersten fremden Gastgeber.
- **O8** Zertifikatswarnung an eigenen Geräten: Zertifikat mit Kurzanleitung anbieten? *Ja.*
- **O9** Swagger ab Werk aus, sobald die Oberfläche fertig ist? *Ja*, in Scheibe 10.
- **O10** Aufenthalt „ohne Abreise“ und „jetzt beenden“ anbieten? *Ja*; Stornieren bleibt dem Kalender-Abgleich.
- **O11** Vergangene Aufenthalte behalten Gastnamen unbegrenzt. Automatisch löschen? *Ja, 90 Tage nach Abreise*, eigenes Vorhaben.
- **O12** „Hausinfos“ heißt am Gästebildschirm „Info“. *Im Manager so lassen* und den Namen aus dem Menü daneben zeigen.
- **O13** Reihenfolge der Scheiben? *Wie oben*; Menü vor den Bereichen, Scheibe 1 vor dem Merge.
