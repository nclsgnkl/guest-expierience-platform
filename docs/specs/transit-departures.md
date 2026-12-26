# ÖPNV-Abfahrten

## Ziel
Gäste sehen auf einen Blick, wann nahe der Unterkunft der nächste Bus oder Zug fährt und wohin.

## Verhalten
- Menüeintrag „Abfahrten“, ab Werk deaktiviert. In der Manager-Oberfläche sucht der Betreiber
  Haltestellen nach Namen (optional ein Ort bevorzugt) und speichert bis zu 8 in fester
  Reihenfolge; die erste ist der Standard. Er sieht den Stand des Fahrplans, Fehler und
  Haltestellen ohne Daten. Ohne Haltestelle steht der Platzhalter da. Die erste Suche wartet, bis
  der Fahrplan geladen ist; ohne Internet lässt sich Gespeichertes trotzdem ändern.
- Enthalten sind Bus, Tram, U-Bahn, Fähre und die Züge des Regionalverkehrs samt S-Bahn. Führt der
  Fahrplan Bahnhof und Bushaltestelle als eine Station oder heißen sie gleich und liegen höchstens
  500 m auseinander, sind sie eine Haltestelle; sonst speichert der Betreiber den Bahnhof eigens.
- Je Abfahrt: Linie, Ziel (letzter Halt), Verkehrsmittel, Steig oder Gleis, soweit der Fahrplan sie
  nennt, und Zeit in Ortszeit („jetzt“, „in X min“, ab 60 Minuten die Uhrzeit, ggf. „morgen“ oder
  Wochentag). Lange Liniennamen sind mit „…“ gekürzt; ganz stehen sie bei der gewählten Fahrt, im
  Filter „Linie“ und in der „Umgebung“ am Weg der Linie.
- Die Überschrift nennt die gewählte Haltestelle, mehrere als Liste („A, B, C“, zu lang mit „…“
  abgeschnitten), sind alle gewählt „Alle Haltestellen“. Bei mehreren Haltestellen öffnet sie eine
  Auswahl mit Häkchen, Liniennummern und „Alle Haltestellen“: Der Name zeigt nur diese und
  schließt, das Häkchen nimmt sie dazu oder weg. Mindestens eine bleibt gewählt, Änderungen
  wirken sofort, „Fertig“ schließt nur. Sind alle gewählt, führt „Alle“ zur ersten zurück.
  Ohne Daten steht statt der Liniennummern „Keine Daten“, solange die Box nicht lädt.
  Beim Verlassen gilt wieder die erste, außer nach „Zurück“.
- Daneben zeigt „In der Umgebung zeigen“ die gewählten Haltestellen im Bereich „Umgebung“; ist er im
  Zimmer nicht aktiv oder nicht eingerichtet, fehlt der Knopf. „Zurück“ bringt die Auswahl der
  Haltestellen wieder; Linie, Richtung und Startzeit beginnen neu.
- Aus der „Umgebung“ öffnet der Bereich mit der Haltestelle, vom Weg einer Linie aus auch mit dem Filter
  „Linie“ auf dieser. Gibt es sie hier nicht, gilt nur die Haltestelle.
- Mehrere gewählte ergeben eine Liste nach Zeit, eine Fahrt an zwei davon steht zweimal darin.
  Jede Zeile nennt dann statt des Verkehrsmittels „ab <Haltestelle>“.
- Antippen einer Fahrt zeigt Linie, Ziel, Verkehrsmittel, den weiteren Weg und immer, auch bei
  nur einer Haltestelle, „ab <Haltestelle> · Steig n“ mit der Abfahrtszeit oder „fällt aus“.
  Anfangs ist die nächste gewählt.
- Verspätete und verfrühte Fahrten zeigen Plan- und neue Zeit, Ausfälle „Fällt aus“, auch bei
  Ankunft und weiterem Weg. Entfallene Halte fehlen dort; entfällt das Ende, gilt der letzte
  bediente als Ziel („endet früher“). Entfällt der Abfahrtsort oder alles danach, fällt sie aus.
- Abfahrtszeit: neutral ohne Echtzeit, grün „pünktlich“ ohne gemeldete Abweichung, gelb
  verspätet, blau „früher“, rot bei Ausfall. Ankunft und Halte tragen nur Gelb und Blau.
- Abfahrten verschwinden nach der späteren von Plan- und gemeldeter Zeit. Ein zu früh
  abgefahrener Bus bleibt bis zur Planzeit ausgegraut und ist nicht vorausgewählt.
- Filter „Linie“ (ab zwei Linien), ganz links: genau eine der Linien an den gewählten Haltestellen;
  gleichnamige verschiedener Verkehrsmittel gelten als eine.
- Filter „Richtung“ (ab zwei Zielen): Endstationen der nächsten sieben Tage an den gewählten
  Haltestellen, gleichnamige oder zu einer Station gehörende Halte als ein Ziel. Er zeigt auch
  Fahrten, die dort nur halten, mit Ankunft.
- Ist „Linie“ oder „Richtung“ gesetzt, bietet der andere Filter nur, was in den nächsten Tagen laut
  Fahrplan dazu passt, auch bei bloßem Halt, und sagt das oben in der Liste („Nur Richtungen der
  Linie 19“). „Ab jetzt“ ändert die Listen nicht; ob ein Filter erscheint, richtet sich nach der
  ungekürzten.
- Filter „Ab jetzt“: Startzeit bis sieben Tage voraus zur halben Stunde; erreicht, gilt „jetzt“.
- Die Filter gelten zusammen. Sie bleiben beim Wechsel der Haltestellen, Linie und Richtung nur,
  wenn es sie dort gibt, also auch nicht, wenn dort in den nächsten Tagen nichts fährt. Gibt es
  beide, aber keine Fahrt dazu, bleibt nur die Linie. Hat eine gewählte Haltestelle noch keine
  Daten, bleiben sie, bis das feststeht. Ein neuer Fahrplan wirkt ebenso. Sie sind einzeln
  entfernbar und beginnen nach dem Verlassen neu. Passt keine Fahrt, sagt der Bildschirm das.
- Deutsch/Englisch, hell/dunkel; die Seite scrollt nicht, nur die Listen.
- Das Widget zeigt Namen und nächste 3 Abfahrten genau einer Haltestelle mit Linie, Ziel und
  Uhrzeit, als „Planzeit“ gekennzeichnet: ohne Echtzeit, also auch ohne Ausfälle. Einstellbar sind
  die Haltestelle (ab zwei gespeicherten; Startwert ohne Vorgabe ist die erste) und deren Linien
  (mehrere, keine gewählt heißt alle). Der Sprung in den Bereich öffnet dort dieselbe Haltestelle,
  ohne Linienauswahl; gibt es sie nicht mehr, gilt die erste.
- Die Box lädt den Fahrplan und behält die Fahrten der gewählten Haltestellen: neu nach Änderung
  der Auswahl (nicht der Reihenfolge) und bei neuem Stand in der Nacht. Versäumtes holt sie
  nach, sobald jemand Bereich oder Widget ansieht, nach einem Fehler frühestens in einer Stunde;
  war der Fahrplan geladen, aber unbrauchbar, jedes Mal doppelt so spät, höchstens nach einem Tag.
- Scheitert das Laden oder kennt der neue Stand keine der Haltestellen, gilt der bisherige
  weiter. Fehlen nur einige, werden die übrigen aktualisiert, die fehlenden sind ohne Daten.
  Ohne Daten ist auch eine Haltestelle, deren Steige alle schon zu einer früheren gehören.
- Ein Fahrplan gilt höchstens 30 Tage. Hat keine gewählte Haltestelle gültige Daten, heißt es
  „lädt“, solange die Box einen Fahrplan holt, sonst „gerade nicht verfügbar“. Hat eine andere
  welche, bleibt der Bereich dabei bedienbar, sodass der Gast wechseln kann.
- Echtzeit wird höchstens alle 2 Minuten geholt, nur solange jemand den Bereich offen hat
  und eine Fahrt ansteht, nie für das Widget. Ohne brauchbare (offline, älter als 5 Minuten,
  unpassend) gilt still die Planzeit.
- Bekommt der Kiosk keine neuen Abfahrten, zeigt er die letzten weiter; abgefahrene
  verschwinden. Nach 5 Minuten gilt auch hier still die Planzeit, ohne Verspätung und Grün; ein
  gemeldeter Ausfall bleibt stehen. Ist keine Fahrt übrig, heißt es „gerade nicht verfügbar“,
  nie „keine Abfahrten“.
- Ist die Box nicht erreichbar, sind Haltestellen, „Linie“, „Richtung“ und „Ab jetzt“ gesperrt. Entfernen
  lässt sich ein Filter nur, wenn das zur Grundansicht führt;
  auch jeder Sprung hierher und „Zurück“ öffnen dann die Grundansicht.
- Quelle: offene Daten von gtfs.de (Fahrplan aus DELFI, CC BY 4.0; Echtzeit CC BY-SA 4.0),
  Adressen änderbar, auf dem Bildschirm genannt. Nur die Box lädt, erst nach Suche oder
  Speichern, und überträgt nichts über Gäste, Unterkunft oder Haltestellen.

## Nicht enthalten
Verbindungsauskunft, Ankünfte, Abfahrtsvorschau in der Haltestellenauswahl, im Bereich
gemerkte oder zimmerabhängige Auswahl, Fernzüge (ICE, IC, EC, Nachtzüge, Flixtrain und ähnliche),
eigene Karte, Störungsmeldungen, Fußweg, Zugangsdaten für Datenquellen.

## Entscheidungen
- Offene Daten selbst auswerten: Die Bedingungen der Auskunftsdienste passen nicht zu einem
  verkauften Produkt, und die Box bleibt schlank.
- Der Bereich filtert nach Linie, Ziel und Zeit: Gäste fragen „wohin“ und „wann“ oder kennen
  ihre Linie. Mehrere Linien zugleich gibt es nur im Widget, um die gewohnten im Blick zu behalten.
- Gleiche Fahrten werden nicht zusammengefasst: Der Gast wählt, wo er einsteigt.
- Was Fernverkehr ist, entscheidet die Box nach Betreiber und Linienname, weil der Fahrplan es nicht
  kennzeichnet. Im Zweifel zeigt sie den Zug, damit kein Regionalzug fehlt.
- „Pünktlich“ nur mit Echtzeit. Verfrühungen gelten wie gemeldet; nur Verspätungen über
  12 Stunden werden verworfen.
