# Modulsystem

## Ziel
Jedes Modul fügt sich auf dieselbe Weise in die App ein: mit seinem Bereich, Karten und Widgets
auf der Startseite und Sprüngen zu anderen Modulen. Alles außer dem Bereich ist freiwillig.

## Verhalten

### Laden
- Bis ein Bereich oder Widget zum ersten Mal bereit ist, zeigt der Kern einen einheitlichen
  Ladebildschirm, erst nach 0,4 Sekunden und dann mindestens so lange, damit nichts flackert. Er
  bleibt, solange die Box die Daten noch beschafft, z. B. beim ersten Laden des Fahrplans.
- Gespeicherte Daten (`offline-and-staleness.md`) zählen als bereit und erscheinen statt des
  Ladebildschirms. Ohne sie steht nach 10 Sekunden ohne Antwort oder ohne brauchbare Daten dort
  „gerade nicht verfügbar“. Der Kiosk fragt weiter und zeigt den Inhalt, sobald er da ist.
- Bereit ist ein Modul, sobald es mit einem Teil seiner Daten bedienbar ist. Von da an ersetzt der
  Kern es nicht mehr, bis der Gast es verlässt: Was nach einer Auswahl oder für einen fehlenden
  Teil lädt, zeigt es selbst klein an Ort und Stelle, ebenso, wenn Daten zu alt sind.

### Karten und Widgets
- Der Betreiber wählt je Unterkunft oder Zimmer aus dem Angebot der Module bis zu 4 Karten und
  beliebig viele Widgets und ihre Reihenfolge, jedes höchstens einmal. Ein Zimmer
  folgt der Unterkunft, bis es eine eigene Auswahl hat; die ersetzt ihre ganz. „Hier keine Karten“
  oder „Hier keine Widgets“ ist eine eigene Angabe. Ein Modul kann mehrere Karten und Widgets anbieten.
- Symbol, Titel und Beschreibung einer Karte kommen vom Modul. Es gibt „Gäste-WLAN“ (WLAN) und
  „Check-out“ mit der Uhrzeit des Aufenthalts (führt zu Info).
- Widgets stehen rechts untereinander, jedes in der festen Höhe, die sein Modul vorgibt, höchstens
  so hoch wie die Spalte. Längerer Inhalt scrollt im Widget.
- Passen nicht alle, scrollt die Spalte und rastet ein: Oben beginnt immer ein Widget, auch das
  letzte ist ganz zu sehen; darunter darf Platz leer bleiben. Am unteren Rand steht, wie viele
  weitere folgen.
- Oben rechts haben Widgets Symbole für die Einstellungen (falls vorhanden) und den Sprung in den
  Bereich. Ein Tipp auf den Inhalt tut beides nie.
- Karten, Widgets und Sprünge erscheinen nur, wenn der Bereich im Zimmer aktiv ist. Hat er keinen
  Inhalt, führen Karten und Sprünge auf seinen Platzhalter; ein Sprung, der etwas Bestimmtes zeigen
  soll, fehlt dann. Das Widget zeigt seinen Rahmen ohne
  Einstellungen und einheitlich, dass noch nichts eingerichtet ist, statt Laden oder „gerade
  nicht verfügbar“. Freie Plätze bleiben leer. Ein fehlerhafter Eintrag fehlt allein.

### Widget-Einstellungen
- Das Modul legt fest, was einstellbar ist: Schalter, Einfach- oder Mehrfachauswahl. Der
  Betreiber gibt die Startwerte vor, der Gast ändert nur Werte.
- Das Symbol dreht das Widget sofort an Ort und Stelle um; die Rückseite sieht für alle gleich aus.
  Fehlen die Einstellungen dann noch, zeigt sie, dass sie laden; „Fertig“ schließt sie so lange nur.
  Sonst speichert „Fertig“ und dreht sichtbar zurück, wobei das Widget wieder schrumpft. Lassen sich
  die Einstellungen nicht laden oder speichern oder fällt die Box beim Laden aus, dreht es ebenso
  zurück und zeigt die bisherigen Werte und einen kurzen Hinweis. Das gilt auch, solange der Box die
  Möglichkeiten eines Felds ganz fehlen, z. B. ohne Fahrplan: Speichern löschte sonst Gewähltes.
- Was es heißt, bei einer Mehrfachauswahl nichts zu wählen, sagt das Modul in einem Hinweis am Feld.
- Ein Feld kann von einem anderen abhängen, z. B. Linien von der Haltestelle: Wechselt der Gast
  diese, wechselt die Auswahl sofort mit. Gewähltes, das es dort nicht gibt, zählt nicht und wird
  nicht gespeichert; wechselt er vor „Fertig“ zurück, ist es wieder da. Eine Einfachauswahl mit
  nur einer Möglichkeit und ein Feld ohne Möglichkeiten erscheinen nicht.
- Braucht die Rückseite mehr Platz, wächst das Widget nach oben und unten (freier Platz unten
  zuerst), nie in der Breite, höchstens auf die ganze Spalte, und schiebt andere hinaus. Es selbst
  ist immer ganz zu sehen; reicht das nicht, scrollt die Rückseite in sich.
- Nur ein Widget zeigt Einstellungen; so lange scrollt die Spalte nicht und die anderen sind nicht
  bedienbar. Danach rastet sie wieder ein.
- Gastwerte gelten für den laufenden Aufenthalt und fehlen beim nächsten; bei einem
  Daueraufenthalt bleiben sie bestehen. Die Box nimmt nur angebotene Werte für Widgets dieses
  Zimmers an. Entfällt eine gewählte Möglichkeit später, gilt sie als nicht gewählt. Bei einer
  Einfachauswahl zählt dann der Startwert, sonst die erste Möglichkeit; Felder, die von ihr
  abhängen, folgen ihr dabei.

### Sprünge und Rückkehr
- Ein Modul kann in ein bestimmtes anderes führen und dort etwas auswählen, z. B. einen Ort.
  „Zurück“ führt ins Ausgangsmodul und öffnet dort wieder, was offen war, soweit das Modul es angibt.
  Führt ein Sprung dorthin, woher der Gast gerade kam, zeigt das Ziel die neue Auswahl ohne
  „Zurück“: So entsteht keine Kette.
- Ein Modul kann Orte und Wege anbieten, die ein anderes auf seiner Karte zeigt, solange beide im
  Zimmer aktiv sind.
- Ebenso kann ein Widget seinem Bereich mitgeben, was es gerade zeigt. „Zurück“ gibt es nach
  Karten und Widgets nicht, die Startseite ist über die Seitenleiste immer erreichbar.
- Fehlt eine Auswahl oder kann das Ziel mit ihr nichts anfangen, öffnet es normal.
- Nach 3 Minuten ohne Berührung erscheint die Startseite, auch aus den Einstellungen, mit dem
  ersten Widget oben. Offene Menüs („Mehr“, Sprache, Darstellung) schließen dabei. Ein Modul kann
  verlangen, offen zu bleiben. Standby ist davon unabhängig.
- Ist die Startseite schon zu sehen, drehen sich offene Widget-Einstellungen ungespeichert zurück,
  dann scrollt die Spalte in einer schnellen, erkennbaren Bewegung nach oben. So lange nimmt sie
  keine Berührung an. Wer wenig Bewegung eingestellt hat, sieht beides ohne Animation.

## Nicht enthalten
Freie Texteingabe in Widget-Einstellungen, eigene Kartentexte des Betreibers.

## Entscheidungen
- Der Entwickler legt das Ziel eines Sprungs fest; der Kern sucht keines.
- Was angeboten wird und einstellbar ist, legt allein die Box fest; der Kiosk stellt es nur dar.
- Die Auswahl eines Sprungs steht nie in der Adresse und enthält keine Codes oder Passwörter.
