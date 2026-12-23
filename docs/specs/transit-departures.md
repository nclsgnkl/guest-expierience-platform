# ÖPNV-Abfahrten

## Ziel
Gäste sehen auf einen Blick, wann an der Haltestelle der Unterkunft der nächste Bus oder Zug
fährt und wohin.

## Verhalten

### Einrichten (Manager-API)
- Eigener Menüeintrag „Abfahrten“, ab Werk deaktiviert. Gilt für die ganze Unterkunft.
- Der Betreiber nennt optional eine Gegend (Ortsname), sucht die Haltestelle nach Namen
  (Treffer aus der Gegend zuerst, mit Gemeinde und Landkreis) und speichert genau eine.
  Eine Vorschau zeigt die Abfahrten, wie Gäste sie sehen.
- Ohne gespeicherte Haltestelle zeigt der Bereich den Platzhalter.

### Bildschirm
- Haltestelle und nächste Abfahrten aller Richtungen: Linie, Ziel, Verkehrsmittel, Zeit, Gleis.
- Zeit: unter 60 Minuten „in X min“ (oder „jetzt“), sonst die Uhrzeit, an einem anderen Tag mit
  „morgen“ bzw. Wochentag. Es gilt die Ortszeit der Haltestelle.
- Verspätungen erscheinen mit geplanter und neuer Zeit, Ausfälle als „Fällt aus“.
- Vergangene Abfahrten verschwinden von selbst. Nachts steht dort die erste Fahrt am Morgen.
- Ein Filter „Wohin?“ bietet „Alle“ und die Endziele der angezeigten Fahrten. Ein Ziel zeigt
  auch Fahrten, die dort nur unterwegs halten, und nennt bei jeder die Ankunft dort. Beim
  Verlassen steht er wieder auf „Alle“.
- Antippen einer Fahrt zeigt ihren weiteren Weg mit Haltestellen und Zeiten; anfangs ist die
  nächste gewählt. Fehlt der Verlauf bei allen Fahrten, bleibt es bei der Liste.
- Deutsch/Englisch, hell/dunkel; die Seite scrollt nicht, nur die Listen.

### Aktualität und Ausfälle
- Die Daten werden höchstens alle 2 Minuten neu geholt und nur, während jemand sie ansieht.
  Alle Kioske teilen sich denselben Stand.
- Sind sie älter als 5 Minuten oder nicht abrufbar, steht „Stand HH:mm – möglicherweise nicht
  aktuell“ dabei; die noch kommenden Fahrten bleiben sichtbar.
- Ohne Stand, mit einem älter als 12 Stunden oder wenn bei veraltetem Stand keine Fahrt mehr
  kommt, heißt es „Abfahrten gerade nicht verfügbar“. Kommt die Verbindung zurück, erholt sich die Anzeige von selbst.

### Datenquelle und Datenschutz
- Nur die Box spricht mit dem Fahrplandienst (Transitous), nie der Kiosk. Ohne Zutun des
  Betreibers geschieht das nicht: Es braucht eine hinterlegte Kontaktangabe, dazu die
  Suche oder Vorschau oder einen aktivierten Bereich mit gespeicherter Haltestelle.
- Übertragen werden nur Gegend, Suchbegriff und Haltestelle des Betreibers und seine
  Kontaktangabe, nie etwas vom Gast.
- Der Bildschirm nennt die Quellen (transitous.org/sources, OpenStreetMap-Mitwirkende).

## Nicht enthalten
Verbindungsauskunft, Ankünfte, zweite Haltestelle, Karte, Störungsmeldungen, Fußweg,
Manager-Oberfläche.

## Entscheidungen
- Transitous erlaubt nur nicht-kommerzielle, quelloffene Anwendungen mit geringer Last. Ob das
  auf eine Unterkunft zutrifft, klärt der Betreiber vor dem Einschalten; alternativ trägt er
  einen anderen (eigenen) Server derselben Schnittstelle ein.
- Gefiltert wird nur nach Ziel: Gäste fragen „wohin“, nicht nach Liniennummern.
- Ohne Echtzeit gilt die Planzeit; „pünktlich“ wird nie behauptet.
