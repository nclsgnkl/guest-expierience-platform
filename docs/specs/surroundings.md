# Umgebung

## Ziel
Gäste finden in Liste und Karte, was es ringsum gibt, was der Gastgeber empfiehlt und wo sie einen Vorteil haben.

## Verhalten
- Menüeintrag „Umgebung“. Bis der Betreiber die Lage der Unterkunft festlegt, steht der Platzhalter da.
- Oben stehen Filter, darunter links die Liste und rechts, kleiner, eine Karte zum Verschieben und Zoomen.
  Fehlt sie noch oder kann der Bildschirm sie nicht zeichnen (nötig ist WebGL2), füllt die Liste den Platz.
- Es gelten „Empfehlungen“, „Alle“ oder eine oder mehrere Kategorien; ein Filter ohne Orte fehlt. Mehrere Kategorien
  zeigen alles, was zu einer von ihnen gehört. „Empfehlungen“ und „Alle“ gelten allein: Sie heben die Kategorien auf
  und umgekehrt. Der Bereich öffnet mit „Empfehlungen“, ohne solche mit „Alle“; das gilt auch wieder, wenn der Gast die
  letzte Kategorie abwählt oder es keine Orte mehr dazu gibt. Sonst wechselt nur der Gast den Filter. Gewählte tragen
  einen Haken. Gibt es nur Haltestellen, öffnet der Bereich mit „Bus & Bahn“.
- Passen die Filter nicht nebeneinander, lassen sie sich seitlich wischen: Ein weicher Rand zeigt, wo weitere folgen,
  der gewählte rückt ganz ins Bild.
- Der Betreiber wählt bis zu 6 Kategorien samt Reihenfolge und sieht, wie viele Orte jede hat. Ab Werk: Restaurants,
  Cafés, Sehenswürdigkeiten, Natur & Aussicht, Einkaufen, Familie; möglich sind auch Bars, Kultur, Baden, Wintersport
  und Gesundheit.
- Die Liste nennt die Anzahl und zeigt alle Orte der gewählten Filter ohne Seiten oder Warten, egal was die Karte zeigt:
  erst die empfohlenen, dann die übrigen, jeweils nach Luftlinie.
- Eine Zeile zeigt Name, Entfernung, Kategorie und, soweit vorhanden, heutige Zeiten (nach Mitternacht mit dem Rest des
  Vorabends), Bild, Notiz, Empfehlung und Vorteil. Die beiden letzten sind auch auf der Karte zu erkennen.
- Die Karte zeigt anfangs, nach jedem Filterwechsel und mit „Zur Unterkunft“ die Unterkunft und die höchstens 20
  nächsten Orte der gewählten Filter bis 1 km. Liegt keiner so nah, zeigt sie den nächsten und alle bis zur doppelten Entfernung,
  höchstens 25 km. Dicht liegende fasst sie mit Anzahl zusammen, empfohlene, Haltestellen und den gewählten nie.
- Antippen in Liste oder Karte öffnet den Ort an Stelle der Liste; die Karte hebt ihn hervor und rückt ihn
  ins Bild. „Zur Liste“ führt an dieselbe Stelle zurück, ein Filterwechsel an den Anfang der neuen Liste.
- Vergrößert füllt die Karte den Platz unter den Filtern. Antippen zeigt dort eine Infokarte mit Name,
  Kategorie, Entfernung, Empfehlung und Vorteil; „Details“ und „Zur Liste“ führen in die normale Ansicht.
- Ein Ort zeigt nach Kategorie, Entfernung und heutigen Zeiten zuerst Vorteil und Notiz, dann, soweit bekannt, Adresse,
  Telefon und die Zeiten der ganzen Woche mit Stand und „An Feiertagen oft abweichend“. „Jetzt geöffnet“ steht nirgends;
  unverständliche Zeiten fehlen.
- Ein QR-Code öffnet ihn auf dem Handy in Google Maps (Route, Fotos, Bewertungen) oder einen Link des Betreibers. Ohne
  Adresse mit Ort öffnet er nur die Stelle: Nach dem Namen allein fände Google womöglich eine andere Filiale.
- Nach dem Verlassen gelten wieder der erste Filter, die normale Ansicht und der anfängliche Kartenausschnitt. Nur
  „Zurück“ aus „Abfahrten“ öffnet wieder die Haltestelle oder den Linienweg mit den Filtern von vorher.

### Orte des Betreibers
- Über die Manager-API ergänzt er Orte der Kartendaten, die er nach Namen sucht, oder legt eigene mit Name, Kategorie,
  Koordinaten und wahlweise Adresse und Telefon an, zusammen höchstens 100. Name, Kategorie, Lage, Adresse, Telefon
  und Zeiten kommen bei ergänzten immer aus den Kartendaten.
- Jeder Ort steht nur einmal da. Als derselbe gilt, was Kategorie und Namen (ohne Groß- und Kleinschreibung, Akzente und
  Zeichen) teilt und in den Kartendaten höchstens 50 m auseinanderliegt; ein eigener Ort ersetzt so einen bis 150 m
  entfernt, weil Koordinaten von Hand kommen, und zählt nicht unter den 150 der Kartendaten.
- Eine neue Ergänzung für einen Ort, den es schon als eigenen oder ergänzten gibt, wird abgelehnt. Werden zwei erst durch
  neue Kartendaten eins, bleibt alles gespeichert: Es gilt der eigene, sonst die erste Ergänzung, und der Betreiber
  sieht, welche Ergänzung deshalb nicht erscheint.
- Möglich sind je Ort eine Notiz (500 Zeichen), bis zu 5 Bilder, „Empfehlung“, „Partner der Unterkunft“, ein eigener
  Link und ein Vorteil aus Angebot („10 % Rabatt“), Einlösung („Zimmerkarte zeigen“) und optionalem letzten Tag, nach dem
  er verschwindet; einmal für alle Notizen eine Unterschrift. Texte in Deutsch und Englisch wie in `module-content.md`.
- Eigene Orte dürfen beliebig weit weg liegen. Bis 250 km steht der Pin zwischen größeren Orten und Fernstraßen,
  dahinter auf leerem Grund. Entfernung und QR-Code gibt es immer.
- Seine Orte stehen unter „Alle“, auch wenn ihre Kategorie kein Filter ist. Orte der Kartendaten kann er ausblenden.
  Fehlt ein ergänzter in neuen, bleibt er mit den letzten Angaben stehen und der Betreiber sieht einen Hinweis.

### Haltestellen
- „Bus & Bahn“ zeigt die in „Abfahrten“ gespeicherten Haltestellen, egal wie weit entfernt, solange dieser Bereich im
  Zimmer aktiv ist. Der Filter steht nach den Kategorien, verhält sich wie eine und zählt nicht zu den 6. Unter „Alle“
  stehen Haltestellen nicht.
- Eine Haltestelle zeigt Name, Entfernung, den QR-Code ihrer Stelle und „Abfahrten ansehen“, bei gültigem Fahrplan auch
  ihre Linien und das Symbol ihres Verkehrsmittels, bei mehreren das der Bahn. Sind Haltestellen oder ein Linienweg zu
  sehen, ist auch gtfs.de als Quelle genannt.
- Aus „Abfahrten“ öffnet der Bereich mit „Bus & Bahn“: bei einer gewählten Haltestelle ist sie offen, bei mehreren
  keine, und die Karte zeigt anfangs die Unterkunft und alle gewählten.
- Antippen einer Linie zeigt ihren Weg in beiden Richtungen zugleich: auf der Karte nur ihre Halte, deren Verbindung und
  die Unterkunft, an jeder Endstation eine Marke mit Namen. Wo sich Hin- und Rückweg unterscheiden, sind beide
  gezeichnet. Die übrigen Halte sind kleine Punkte, ihr Name steht da, wenn Platz ist oder der Gast sie antippt.
- Links stehen die Halte in einer Liste von Endstation zu Endstation, die Haltestelle hervorgehoben. Hält die Linie
  irgendwo nur in einer Richtung, steht dort „nur Richtung <Endstation>“. Eine Ringlinie hat nur eine Marke, und ihre
  Liste endet, wo sie beginnt; statt „nur Richtung …“ heißt es dort „nur in einer Richtung“. „Zur Haltestelle“ führt
  zurück, auch von der vergrößerten Karte; „Abfahrten ansehen“ zeigt hier nur die Abfahrten dieser Linie.
- Je Richtung gilt der häufigste Weg der kommenden Tage. Fährt mindestens jede dritte Fahrt, die ihn ganz zurücklegt,
  noch weiter, reicht er bis dorthin. Nimmt mindestens jede vierte Fahrt der Linie einen anderen Weg als den gezeigten,
  steht das dabei; wer nur einen Teil davon fährt, zählt nicht dazu. Eine Fahrt hin und zurück ist keine Ringlinie,
  sondern zeigt beide Richtungen. Hält die Linie an der Haltestelle selbst nur in einer Richtung, ist nur diese zu sehen und das gesagt. Die Halte
  sind gerade und gestrichelt verbunden, mit dem Hinweis „Verbindung schematisch, nicht der genaue Fahrweg“.
- Die Karte zeigt anfangs den ganzen Weg, auch einen langen, und die Unterkunft, wenn sie höchstens 25 km davon entfernt
  liegt.
- Der Weg lädt erst beim Antippen und zeigt das an Ort und Stelle; geht es nicht, heißt es „gerade nicht verfügbar“.
  Ohne Box sind die Linien gesperrt, ein offener Weg bleibt stehen.

### Kartendaten
- Karte und Orte liegen auf der Box: bis 25 km in vollem Detail, bis 50 km gröber, bis 250 km als Übersicht. Daraus
  erscheinen je Kategorie die 150 nächsten Orte mit Namen, höchstens 25 km entfernt.
- Die Box lädt sie selbst, sobald die Lage feststeht, und erneuert sie wöchentlich nachts, jede Box zu anderer Zeit und
  nur, wenn es Neues gibt. Der Betreiber kann das abschalten und das Laden selbst starten, höchstens einmal je Stunde.
- Scheitert es, gelten die bisherigen ohne Ablauf weiter, Karte und Orte unabhängig voneinander, und die Box versucht es
  in wachsenden Abständen erneut. Der Betreiber sieht das Alter beider, ob sie lädt, und den letzten Fehler.
- Vor dem ersten Laden stehen nur seine Orte und die Haltestellen da; ohne beides lädt der Bereich oder ist „gerade
  nicht verfügbar“. Danach fehlt ohne Internet nichts, ohne Box nur, was von Karte und Bildern noch nicht zu sehen war;
  gesperrt sind nur die Linien der Haltestellen.
- Quelle: OpenStreetMap (ODbL), auch ohne Karte genannt. Die Server erfahren nur einen grob gerundeten Ausschnitt.

## Nicht enthalten
Wanderrouten, Wegbeschreibung und Gehzeit, Suche für Gäste, Bewertungen, Fotos fremder Anbieter, Satellitenbild,
weitere Haltestellen, genauer Fahrweg, Abfahrtszeiten am Linienweg, Notiz, Vorteil und Empfehlung an Haltestellen,
Buchung, Aktionskarte und Widget, Zugriffszahlen, Manager-Oberfläche.

## Entscheidungen
- OpenStreetMap statt Google: Google verlangt eine Verbindung vom Bildschirm zu Google, erlaubt kein Speichern
  und im EWR keine Karte mit eigens abgerufenen Ortsdaten. Bewertungen gibt es deshalb nur auf dem Handy.
- Ganze Ausschnitte statt einzelner Abfragen: Die öffentlichen Abfragedienste schließen gewerbliche Apps aus. Die Box
  lädt sie selbst, damit neben den Boxen nichts betrieben werden muss.
- Haltestellen kommen aus dem Fahrplan, nicht aus OpenStreetMap: So gehört jede sicher zu ihren Abfahrten.
- Ergänzen statt überschreiben: So bleiben die Angaben eines Orts mit jedem Laden aktuell.
- Die Liste folgt dem Kartenausschnitt nicht: Sonst verschwänden Orte beim Verschieben der kleinen Karte.
