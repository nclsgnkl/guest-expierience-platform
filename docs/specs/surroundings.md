# Umgebung

## Ziel
Gäste finden in Liste und Karte eine kleine Auswahl guter Orte, die der Gastgeber getroffen hat, und sehen, wo sie einen
Vorteil haben. Für die breite Suche nutzen sie Google Maps oder TripAdvisor.

## Verhalten
- Menüeintrag „Umgebung“. Bis der Betreiber die Lage der Unterkunft festlegt, steht der Platzhalter da.
- Oben stehen Filter, darunter links die Liste und rechts, kleiner, eine Karte zum Verschieben und Zoomen.
  Fehlt sie noch oder kann der Bildschirm sie nicht zeichnen (nötig ist WebGL2), füllt die Liste den Platz.
- Es gelten „Alle“, „Empfehlungen“ oder eine oder mehrere Kategorien, in dieser Reihenfolge. Ein Filter fehlt, wenn er
  keinen Ort oder dieselben wie „Alle“ zeigt. Mehrere Kategorien zeigen alles, was zu einer von ihnen gehört. „Alle“ und
  „Empfehlungen“ gelten allein: Sie heben die Kategorien auf und umgekehrt. Der Bereich öffnet mit „Alle“; das gilt auch
  wieder, wenn der Gast die letzte Kategorie abwählt oder es keine Orte mehr dazu gibt. Sonst wechselt nur der Gast den
  Filter. Gewählte tragen einen Haken. Gibt es nur Haltestellen, öffnet der Bereich damit, ohne beides steht dort „Hier
  sind noch keine Orte eingetragen“.
- Passen die Filter nicht nebeneinander, lassen sie sich seitlich wischen: Ein weicher Rand zeigt, wo weitere folgen,
  der gewählte rückt ganz ins Bild.
- Kategorien in fester Reihenfolge: Restaurants, Cafés, Bars, Sehenswürdigkeiten, Kultur, Natur & Aussicht, Baden,
  Wintersport, Familie, Einkaufen, Gesundheit.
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
- Gäste sehen nur Orte, die der Betreiber ausgewählt hat, zusammen höchstens 100: In der Manager-Oberfläche übernimmt er
  Orte aus OpenStreetMap oder legt eigene mit Name, Kategorie, Lage und wahlweise Adresse und Telefon an.
- Zum Übernehmen sucht er nach Namen, Kategorie oder beidem und erhält die 20 nächsten mit Adresse, Telefon, Zeiten und
  dem Hinweis, ob er sie schon übernommen hat. Name, Kategorie, Lage, Adresse, Telefon und Zeiten bleiben die aus
  OpenStreetMap und mit jedem Laden aktuell.
- Führt OpenStreetMap einen Ort doppelt (gleiche Kategorie, gleicher Name, höchstens 50 m entfernt), erscheint er in der
  Suche einmal. Was der Betreiber selbst doppelt wählt, steht doppelt da.
- Je Ort sind möglich, aber nicht nötig: eine Notiz (500 Zeichen), bis zu 5 Bilder, „Empfehlung“, „Partner der
  Unterkunft“, ein eigener Link (nur `https`) und ein Vorteil aus Angebot („10 % Rabatt“), Einlösung („Zimmerkarte zeigen“) und
  optionalem letzten Tag, nach dem er bei Gästen verschwindet und beim Betreiber als abgelaufen dasteht; einmal für alle Notizen eine Unterschrift. Texte in Deutsch und
  Englisch wie in `module-content.md`.
- Eigene Orte dürfen beliebig weit weg liegen. Bis 250 km steht der Pin zwischen größeren Orten und Fernstraßen,
  dahinter auf leerem Grund. Entfernung und QR-Code gibt es immer.
- Fehlt ein übernommener Ort in neuen Kartendaten, bleibt er mit den letzten Angaben stehen, und der Betreiber sieht einen
  Hinweis und was Gäste davon sehen.
- Was der Betreiber ändert, sammelt sich auf der Seite, bis er alles zusammen speichert. Hat inzwischen jemand anderes
  gespeichert, bleiben seine Änderungen und kommen Ort für Ort auf den neuen Stand; was beide geändert haben, wird genannt.

### Haltestellen
- „Bus & Bahn“ zeigt die in „Abfahrten“ gespeicherten Haltestellen, egal wie weit entfernt, solange dieser Bereich im
  Zimmer aktiv ist. Der Filter steht nach den Kategorien und verhält sich wie eine. Unter „Alle“ stehen Haltestellen
  nicht.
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
- Die Lage kommt aus eingefügten Koordinaten oder einem Link von Google Maps, Apple Karten oder OpenStreetMap; gelesen
  wird er nur auf der Seite. Sie zeigt, wie weit und in welcher Richtung das von der nächsten größeren Stadt liegt, und
  bietet an, vertauschte Zahlen zu tauschen. Kurze Links nennen keine Stelle: Dann steht da, wie es stattdessen geht.
- Ändert sich die Lage, sagt die Seite vor dem Speichern, ob Karte und Orte neu zu laden sind. Die ausgewählten Orte
  bleiben.
- Karte und Orte liegen auf der Box: bis 25 km in vollem Detail, bis 50 km gröber, bis 250 km als Übersicht. Die
  Suche kennt daraus Orte mit Namen bis mindestens 25 km; weiter entfernte legt der Betreiber selbst an.
- Die Box lädt sie selbst, sobald die Lage feststeht, und erneuert sie wöchentlich nachts, jede Box zu anderer Zeit und
  nur, wenn es Neues gibt. Der Betreiber kann das abschalten und das Laden selbst starten, höchstens einmal je Stunde.
- Scheitert es, gelten die bisherigen ohne Ablauf weiter, Karte und Orte unabhängig voneinander, und die Box versucht es
  in wachsenden Abständen erneut. Der Betreiber sieht das Alter beider, ob sie lädt, und den letzten Fehler.
- Vor dem ersten Laden kann er nur eigene Orte anlegen. Danach fehlt ohne Internet nichts, ohne Box nur, was von Karte
  und Bildern noch nicht zu sehen war; gesperrt sind nur die Linien der Haltestellen.
- Quelle: OpenStreetMap (ODbL), auch ohne Karte genannt, sobald ein übernommener Ort dabei ist. Die Server erfahren nur
  einen grob gerundeten Ausschnitt.

## Nicht enthalten
Wanderrouten, Wegbeschreibung und Gehzeit, Suche für Gäste, Bewertungen, Fotos fremder Anbieter, Satellitenbild,
weitere Haltestellen, genauer Fahrweg, Abfahrtszeiten am Linienweg, Notiz, Vorteil und Empfehlung an Haltestellen,
Buchung, Aktionskarte und Widget, Zugriffszahlen.

## Entscheidungen
- OpenStreetMap statt Google: Google verlangt eine Verbindung vom Bildschirm zu Google, erlaubt kein Speichern
  und im EWR keine Karte mit eigens abgerufenen Ortsdaten. Bewertungen gibt es deshalb nur auf dem Handy.
- Ganze Ausschnitte statt einzelner Abfragen: Die öffentlichen Abfragedienste schließen gewerbliche Apps aus. Die Box
  lädt sie selbst, damit neben den Boxen nichts betrieben werden muss.
- Haltestellen kommen aus dem Fahrplan, nicht aus OpenStreetMap: So gehört jede sicher zu ihren Abfahrten.
- Angaben aus OpenStreetMap lassen sich nicht überschreiben: So bleiben sie mit jedem Laden aktuell.
- Kein Schalter für alle Orte: Die Auswahl ist der Wert, die breite Suche können andere besser.
- Haltestellen fehlen unter „Alle“: Sie sind kein Tipp und stünden sonst zwischen den ausgewählten Orten.
- Die Liste folgt dem Kartenausschnitt nicht: Sonst verschwänden Orte beim Verschieben der kleinen Karte.
