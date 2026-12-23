# Plan: Abfahrten aus GTFS statt Transitous (Spec: `transit-departures.md`)

## Ansatz
- **Speicher:** Tabellen `transit_*` des Moduls (V12), wie GTFS geschlüsselt: alle Halte für die Suche
  (`transit_stop_index`), dazu Halte, Linien, Verkehrstage, Fahrten und Halte-Zeiten, heute nur die der
  Haltestelle; `transit_feed` = Stand, ETag, Fehler. Kein Volume, nicht im Host-JSON. Das Zip ist nur eine
  temporäre Datei. Umschalten in einer Transaktion. Fahrplan der Haltestelle im Speicher gehalten.
- **Haltestelle:** gespeichert als Name+Koordinaten (+region), ohne GTFS-ids und `modes`. Je Import neu
  auflösen: gleicher Name bis 500 m, samt Parent-Station und deren Steigen. Suche über den Halte-Index
  (alle Wörter, ä=ae); Gegend = Median der Halte mit dem Ortsnamen; `area` = Entfernung.
- **Import** (ein Thread, nie im Request): bedingter GET (ETag/If-Modified-Since), nur wenn der geladene
  Stand diese Haltestelle schon bedient hat; prüfen, filtern (`stop_times` zweimal streamen), tauschen.
  Fehlt die Haltestelle im neuen Stand, wird nur der Halte-Index ersetzt, die Fahrten bleiben. Haltestelle
  geändert: neu laden. Haltestelle entfernt: Fahrten löschen, Index bleibt. Während des Laufs geändert:
  noch ein Lauf.
- **Auslöser:** Suche (kein Index, sonst >36 h ungeprüft), PUT, nachts 03:00, Ansehen (Haltestelle noch
  nicht geladen oder >36 h ungeprüft). Nach Fehlschlag ohne Betreiberaktion frühestens nach 1 h. Kein
  Modulname im Kern: SPI `NightlyModule`, `ModuleHostControl.runNightly()`, `ModuleScheduler`.
- **Grenzen:** Zip ≤ 600 MB, vorher ≥ 1 GB frei, Download ≤ 30 min; nur bekannte Einträge streamen, nie
  entpacken; beim Lesen zählen: `stop_times` ≤ 4 GB, andere ≤ 500 MB, Zeile ≤ 8 KB; ≤ 200 Halte,
  40 000 Fahrten, 1 Mio. Halte-Zeilen. Logs ohne URL (kann künftig ein Token tragen) und Antwort.
- **Zeiten:** Verkehrstag = Mittag minus 12 h in `agency_timezone`, Zeiten ≥ 24:00; ab vorgestern bis
  +7 Tage; `calendar` + `calendar_dates` (beide optional). Keine Abfahrt am letzten Halt oder bei
  `pickup_type=1`; Ziel = letzter Halt. Ablauf = 30 Tage nach Last-Modified des Builds. `asOf` = jetzt.
  `route_type` (auch erweiterte) auf die bisherigen `mode`-Werte; `S<n>` = SUBURBAN, RB/RE = REGIONAL_RAIL.
- **Konfig:** `GXP_TRANSIT_STATIC_URL`, `GXP_TRANSIT_REALTIME_URL` (ganze Datei-URLs, Vorgabe gtfs.de
  `germany/nv_free/latest.zip` und `realtime-free.pb`), User-Agent nur Produkt+Version.
- **Tests:** kleine synthetische GTFS-Zips/Protobufs im Test erzeugt, lokaler Fake-HTTP-Server; `%test`
  und `%dev` zeigen auf einen geschlossenen Port. Nie die echten Server.

## Schritte
### 1 GTFS lesen (reine Logik, unverdrahtet)
- [x] CSV (Quotes, BOM, Spalten per Kopfzeile) und Zip-Lesen mit Grenzen
- [x] Haltestellensuche, Gruppieren, Wiederfinden nach Name+Koordinaten
- [x] Import der Fahrten der Haltestelle; Tests: Steige, fehlende Haltestelle, Grenzen, kaputtes Zip
### 2 Abfahrten berechnen
- [x] `TransitLiveDto` aus dem Fahrplan der Haltestelle, Verspätungen als leer vorbelegter Eingang
- [x] Tests: gestriger Verkehrstag, ≥ 24:00, beide Sommerzeit-Wechsel, Ausnahmen, Endhalt, Ablauf
### 3 Laden und Umstellen (Backend)
- [x] Download, Import-Lauf, Status, Auslöser, Nachtjob; Fehler lassen alte Daten stehen
- [x] Contract: Stop ohne `id`/`modes`, `GET …/transit/timetable` (Status), Suche 503
      `transit-timetable-loading`, `transit-contact-missing` entfällt; API-Client neu; Security-Tests
- [x] `TransitousClient`, `DepartureCache`, Kontakt-Variable und ihre Tests löschen
### 4 Betrieb und Oberfläche
- [x] README; compose-Variable; Dev-Seed ohne id; Seeder-Test
- [x] Frontend nur Quellenzeile (+ Spec): „Fahrplan: DELFI e.V. / gtfs.de (CC BY 4.0), gefiltert“; Wortlaut vorher
      auf gtfs.de prüfen; `grep -ri transitous` leer (außer Git und diesem Plan)
- [x] Manuell auf dem Pi mit „Pentling Ortsmitte“: Suche, Importdauer, Speicher, Plattenplatz, Abfahrten
### 5 Echtzeit (`org.mobilitydata:gtfs-realtime-bindings`, freigegeben)
- [ ] Echten Feed einmal von Hand ansehen: `route_id`, `stop_id`, `start_time`, `feed_version`? Fehlt
      alles, womit sich ein fremder Build erkennen lässt: anhalten und zurückmelden
- [ ] Abruf beim Ansehen, alle ≥ 120 s, nur wenn eine Fahrt binnen 2 h; Request wartet ≤ 3 s, Abruf ≤ 30 s,
      entpackt ≤ 100 MB; Entities einzeln parsen, nur eigene `trip_id` + `start_date` behalten
- [ ] Verwerfen, wenn `route_id`/`stop_id`(je sequence) widersprechen oder Header > 5 min alt
- [ ] Letztes Update mit sequence ≤ Halt, je Folgehalt ebenso; < −3 min oder > 12 h = keine Angabe;
      CANCELED, alle Halte oder eigener SKIPPED = „Fällt aus“
- [ ] Tests zu jeder Regel; Attribution „· Echtzeit: gtfs.de (CC BY-SA 4.0)“; Speicher/Volumen messen
