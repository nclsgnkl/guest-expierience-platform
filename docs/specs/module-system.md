# Modulsystem

## Ziel
Jedes Modul fügt sich auf dieselbe Weise in die App ein: mit seinem Bereich, Karten und Widgets
auf der Startseite und Sprüngen zu anderen Modulen. Alles außer dem Bereich ist freiwillig.

## Verhalten

### Laden
- Bis laufende Daten da sind, zeigt der Kern einen einheitlichen Ladebildschirm, erst nach
  0,3 Sekunden, damit nichts flackert. Er bleibt, solange die Box die Daten noch beschafft.
- Ohne Antwort nach 10 Sekunden oder ohne brauchbare Daten steht dort „gerade nicht verfügbar“.
  Der Kiosk fragt weiter und zeigt den Inhalt, sobald er da ist.
- Gezeigte Daten ersetzt der Ladebildschirm nie. Ob alte Daten noch taugen, beurteilt das Modul.
- Lädt ein offener Bereich nach einer Auswahl des Gasts nach, bleibt er bedienbar stehen.

### Karten und Widgets
- Der Betreiber wählt je Unterkunft oder Zimmer aus dem Angebot der Module höchstens 4 Karten
  und 3 Widgets und ihre Reihenfolge, jedes höchstens einmal. Eine eigene Auswahl des Zimmers
  ersetzt die der Unterkunft ganz. Ein Modul kann mehrere Karten und Widgets anbieten.
- Symbol, Titel und Beschreibung einer Karte kommen vom Modul. Es gibt: „Check-out“ und
  „Wichtige Infos“ (Info), „Gäste-WLAN“ (WLAN), „Abfahrten“ (ÖPNV).
- Widgets stehen rechts untereinander. Oben rechts haben sie Symbole für die Einstellungen
  (falls vorhanden) und den Sprung in den Bereich. Ein Tipp auf den Inhalt tut beides nie.
- Karten, Widgets und Sprünge erscheinen nur, wenn der Bereich im Zimmer aktiv ist und Inhalt
  hat. Freie Plätze bleiben leer. Ein fehlerhafter Eintrag fehlt allein.

### Widget-Einstellungen
- Das Modul legt fest, was einstellbar ist: Schalter, Einfach- oder Mehrfachauswahl. Der
  Betreiber gibt die Startwerte vor, der Gast ändert nur Werte.
- Das Symbol dreht das Widget an Ort und Stelle um; die Rückseite sieht für alle gleich aus.
  „Fertig“ speichert und dreht zurück, „Abbrechen“ verwirft, „Zurücksetzen“ trägt die Startwerte
  ein. Lässt sich nicht speichern, bleibt die Rückseite offen und sagt das.
- Braucht die Rückseite mehr Platz, wächst das Widget nach oben und unten, nie in der Breite,
  höchstens auf die ganze Spalte, und schiebt andere hinaus. Es selbst ist immer ganz zu sehen;
  reicht das nicht, scrollt die Rückseite in sich. Beim Schließen kehren alle an ihren Platz zurück.
- Nur ein Widget zeigt Einstellungen; so lange sind die anderen nicht bedienbar.
- Gastwerte gelten für den laufenden Aufenthalt und fehlen beim nächsten. Die Box nimmt nur
  angebotene Werte für Widgets dieses Zimmers an. Entfällt eine gewählte Möglichkeit später,
  gilt sie als nicht gewählt.

### Sprünge und Rückkehr
- Ein Modul kann in ein bestimmtes anderes führen und dort etwas auswählen, z. B. einen Ort.
  Kann das Ziel damit nichts anfangen, öffnet es normal. „Zurück“ führt ins Ausgangsmodul; nach
  Karten und Widgets gibt es kein „Zurück“.
- Nach 3 Minuten ohne Berührung erscheint die Startseite, auch aus den Einstellungen; offene
  Widget-Einstellungen schließen ungespeichert. Ein Modul kann verlangen, offen zu bleiben.
  Standby ist davon unabhängig.

## Nicht enthalten
Karten- und POI-Modul, freie Texteingabe in Widget-Einstellungen, eigene Kartentexte des
Betreibers.

## Entscheidungen
- Der Entwickler legt das Ziel eines Sprungs fest; der Kern sucht keines.
- Was angeboten wird und einstellbar ist, legt allein die Box fest; der Kiosk stellt es nur dar.
- Die Auswahl eines Sprungs steht nie in der Adresse und enthält keine Codes oder Passwörter.
