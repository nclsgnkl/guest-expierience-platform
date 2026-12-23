# ÖPNV-Abfahrten

## Ziel
Gäste sehen auf einen Blick, wann an der Haltestelle der Unterkunft der nächste Bus oder Zug
fährt und wohin.

## Verhalten

### Einrichten (Manager-API)
- Eigener Menüeintrag „Abfahrten“, ab Werk deaktiviert. Gilt für die ganze Unterkunft.
- Der Betreiber nennt optional eine Gegend (Ortsname), sucht die Haltestelle nach Namen und
  speichert genau eine; Steige eines Bahnhofs zählen als eine. Treffer nahe der Gegend stehen
  zuerst, mit Entfernung dorthin. Eine Vorschau zeigt die Abfahrten, wie Gäste sie sehen.
- Hat die Box noch keinen Fahrplan, startet die Suche das Laden und meldet das.
- Der Betreiber sieht Stand und Gültigkeit des Fahrplans, laufendes Laden und den letzten Fehler.
- Ohne gespeicherte Haltestelle zeigt der Bereich den Platzhalter.

### Bildschirm
- Haltestelle und nächste Abfahrten aller Richtungen: Linie, Ziel (letzte Haltestelle der Fahrt),
  Verkehrsmittel, Zeit, Gleis.
- Zeit: unter 60 Minuten „in X min“ (oder „jetzt“), sonst die Uhrzeit, an einem anderen Tag mit
  „morgen“ bzw. Wochentag. Es gilt die Ortszeit der Haltestelle.
- Verspätete und verfrühte Fahrten erscheinen mit geplanter und neuer Zeit, verfrühte zusätzlich
  mit „früher“, Ausfälle als „Fällt aus“. Das gilt für die Abfahrt, die Ankunft am gewählten Ziel
  und die Halte im weiteren Weg. Entfällt nur
  ein Teil des Wegs, fehlen diese Halte im weiteren Weg; entfällt das Ende, ist Ziel der letzte
  bediente Halt, mit „endet früher“. Trifft es die eigene Haltestelle oder jeden Halt danach,
  heißt es ebenfalls „Fällt aus“.
- Farbe der Abfahrtszeit: neutral ohne Echtzeit für die Fahrt; grün mit „pünktlich“, wenn die
  Echtzeit keine Abweichung meldet (auch vor Fahrtbeginn); Warngelb bei Verspätung und Blau bei
  „früher“, die Planzeit durchgestrichen; rot bei Ausfall. Ankunft und Halte tragen nur Gelb und
  Blau. Ein veralteter Stand zeigt nichts mehr grün.
- Vergangene Abfahrten verschwinden von selbst, nach der späteren von Plan- und gemeldeter Zeit.
  Ist ein verfrühter Bus schon weg, bleibt seine Zeile bis zur Planzeit ausgegraut stehen, nennt
  die Uhrzeit statt der Restzeit und ist nicht vorausgewählt. Nachts steht dort die erste Fahrt
  am Morgen.
- Ein Filter „Richtung“ wählt eine der Endstationen der kommenden sieben Tage (erst ab zwei).
  Halte, die der Fahrplan zu einer Station zusammenfasst, sind ein Ziel, auch unter verschiedenen
  Namen; es heißt wie der vollständigste davon. Ein Ziel zeigt auch Fahrten, die dort nur
  unterwegs halten, und nennt bei jeder die Ankunft dort.
- Ein Filter „Ab jetzt“ wählt eine Startzeit: heute, morgen oder ein Tag bis sieben Tage voraus,
  zur vollen oder halben Stunde; ein Tipp auf die Uhrzeit übernimmt sie. Ist sie erreicht, gilt
  wieder „jetzt“. Für spätere Zeiten fehlt meist die Echtzeit, sie stehen dann neutral da.
- Unter einem Filter sind es die nächsten passenden Abfahrten, auch Tage später. Passt keine,
  sagt der Bildschirm das. Jeder Filter lässt sich einzeln entfernen; beim Verlassen stehen beide
  wieder auf Anfang.
- Antippen einer Fahrt zeigt ihren weiteren Weg mit Zeiten; anfangs ist die nächste gewählt.
- Deutsch/Englisch, hell/dunkel; die Seite scrollt nicht, nur die Listen.

### Widget
- Zeigt die nächsten 3 Abfahrten mit Linie, Ziel und Uhrzeit, als „Planzeit“ gekennzeichnet:
  ohne Echtzeit, also auch ohne Verspätungen und Ausfälle.
- Einstellbar sind die Linien der Haltestelle (mehrere möglich, keine gewählt heißt alle).

### Fahrplan und Echtzeit
- Die Box lädt den ganzen Fahrplan und behält daraus die Haltestellen für die Suche und die
  Fahrten ihrer Haltestelle: nach dem Speichern, auch bei jedem Wechsel, und sobald nachts ein
  neuer Stand vorliegt. Die geladene Datei bewahrt sie nicht auf. Fehlt der Fahrplan oder wurde
  die Prüfung versäumt, holt sie das nach, sobald jemand die Abfahrten oder das Widget ansieht.
- Scheitert das Laden oder fehlt die Haltestelle im neuen Stand, gilt der bisherige weiter.
- Ein Fahrplan gilt höchstens 30 Tage. Ohne gültigen Fahrplan erscheint der Ladebildschirm,
  solange die Box einen lädt, sonst „gerade nicht verfügbar“.
- Verspätungen und Ausfälle werden höchstens alle 2 Minuten geholt, nur während jemand den
  Bereich geöffnet hat und demnächst eine Fahrt ansteht. Sie erscheinen also kurz nach dem Öffnen.
- Ohne Echtzeit (kein Internet, älter als 5 Minuten, unpassend zum Fahrplan, unglaubwürdig) gilt
  ohne Hinweis die Planzeit. Der Fahrplan funktioniert so auch offline.
- Erreicht der Kiosk die Box nicht, steht nach 5 Minuten „Stand HH:mm – möglicherweise nicht
  aktuell“ dabei; nach 12 Stunden oder ohne kommende Fahrt „nicht verfügbar“. Ebenso, wenn sie
  eine neue Filterwahl nicht beantwortet.

### Datenquelle und Datenschutz
- Quelle sind die offenen Daten von gtfs.de: Fahrplan aus dem DELFI-Datensatz (CC BY 4.0),
  Echtzeit CC BY-SA 4.0. Die Adressen kann der Betreiber ändern. Der Bildschirm nennt Quellen
  und Lizenzen.
- Nur die Box lädt, nie der Kiosk, und erst nach einer Suche oder gespeicherten Haltestelle. Sie
  überträgt nichts über Gäste, Unterkunft oder Haltestelle; gefiltert wird auf der Box.

## Nicht enthalten
Verbindungsauskunft, Ankünfte, zweite Haltestelle, Fernverkehr, Karte, Störungsmeldungen,
Fußweg, Zugangsdaten für Datenquellen, Manager-Oberfläche.

## Entscheidungen
- Offene Daten selbst auswerten statt einen Auskunftsdienst fragen: Dessen Bedingungen passen
  nicht zu einem verkauften Produkt, und die Box bleibt schlank.
- Im Bereich wird nach Ziel und Startzeit gefiltert, nicht nach Liniennummern: Gäste fragen
  „wohin“ und „wann“. Das Widget filtert nach Linien, um die gewohnte im Blick zu behalten.
- „Pünktlich“ nur mit Echtzeit für die Fahrt; im Zweifel gilt neutral die Planzeit.
- Verfrühungen erscheinen so, wie die Quelle sie meldet, auch große und schon vor Fahrtbeginn:
  Die Box beurteilt nicht, was ein Datenfehler ist. Nur Verspätungen über 12 Stunden gelten
  nicht.
