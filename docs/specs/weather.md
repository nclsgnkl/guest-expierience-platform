# Wetter

## Ziel
Gäste sehen auf einen Blick, wie das Wetter an der Unterkunft gerade ist und was sie in den nächsten
Stunden und Tagen erwartet, etwa ob sie einen Schirm brauchen.

## Verhalten
- Menüeintrag „Wetter“, ab Werk deaktiviert. In der Manager-Oberfläche sucht der Betreiber eine
  Vorhersagestation nach Name oder Koordinaten (dann die nächsten zuerst, mit Entfernung und Höhe)
  und speichert sie mit dem Ortsnamen, den der Gast liest. Er sieht Stand, letzten Abruf und Fehler.
  Ohne Station steht der Platzhalter da. Suchen geht nur mit Internet, Gespeichertes ändern auch ohne.
- „Jetzt“ ist die Vorhersage für die laufende Stunde, keine Messung: Temperatur, Wetterlage, Wind
  (Böen ab 40 km/h), Höchst- und Tiefstwert und Niederschlagsrisiko von heute, nächster Sonnenauf-
  oder -untergang. Nachts gelten Mondsymbole und „Klar“ statt „Sonnig“.
- Ein Hinweis sagt, was in den nächsten 12 Stunden kommt: „Regen ab 16 Uhr“, „Trocken ab
  18 Uhr“ (ab zwei trockenen Stunden in Folge), „Weiter Regen“ oder „Bleibt trocken“. Er nennt die
  Art des Niederschlags.
- Sieben Tage ab heute mit Symbol, Risiko (ab 10 %), Tiefst- und Höchstwert. Ein Tipp zeigt den Tag
  im Verlauf, sonst stehen dort die nächsten 24 Stunden: Temperatur, Wetterlage und Risiko in
  Schritten von zwei Stunden, jeweils die schwerere Lage und das höhere Risiko. Nach dem Verlassen
  gilt wieder heute.
- Das Symbol eines Tages ist der schwerste Niederschlag, der zwischen 6 und 22 Uhr zusammen mit
  schwererem mindestens drei Stunden fällt; für Regen jeder Art zählen Schnee und Schneeregen dabei
  nicht mit. Kommen die drei Stunden nur mit ihnen zusammen, ist es Schneeregen. Gewitter und
  gefrierender Regen gelten schon ab einer Stunde, sonst Nebel ab drei Stunden, sonst die häufigste
  Bewölkung. Heute zählen für Symbol, Risiko und Wind nur die Stunden, die noch kommen,
  für Höchst- und Tiefstwert der ganze Tag. Fehlt der Box dessen Anfang, etwa nach der Einrichtung,
  holt sie ihn aus einer älteren Vorhersage; nur wenn es die nicht gibt, fehlt der betroffene Wert.
- Das Widget „Wetter heute“ zeigt jetzt, Höchst- und Tiefstwert und vier Schritte alle drei Stunden ab
  der nächsten vollen Stunde, auch über Mitternacht: Temperatur zu dieser Stunde, schwerste Lage der
  drei Stunden ab dort. Den Hinweis zeigt es nur, wenn Niederschlag beginnt oder aufhört. Ort, Tage,
  Risiko und Wind stehen nur im Bereich. Es hat keine Einstellungen.
- Zeiten in Ortszeit der Unterkunft, Temperaturen in ganzen °C, Wind in km/h, in beiden Sprachen.
- Die Box fragt höchstens einmal je Stunde nach einer neuen Vorhersage und nur, solange jemand
  Bereich oder Widget ansieht, nach einem Fehler frühestens nach 10 Minuten. Scheitert es, gilt die
  bisherige weiter, auch nach einem Neustart. Speichert der Betreiber eine andere Station, verwirft
  die Box sie sofort und lädt die neue.
- Eine Vorhersage gilt 48 Stunden ab ihrem Stand; so lange rückt die Anzeige mit der Uhr weiter, auch
  ohne Box oder Internet. Danach heißt es „gerade nicht verfügbar“. Der Bereich nennt den Stand immer,
  das Widget erst, wenn er älter als 12 Stunden ist.
- Ohne Box ist nichts gesperrt: Alle Tage liegen auf dem Kiosk.
- Quelle: offene Daten des Deutschen Wetterdienstes (CC BY 4.0), Adressen änderbar, in Bereich und
  Widget genannt. Nur die Box lädt und nennt dabei allein die Station, nichts über Gäste, Unterkunft
  oder deren Koordinaten.

## Nicht enthalten
Amtliche Warnungen, Regenradar, Messwerte, gefühlte Temperatur, Pollen, UV, mehrere Orte, Fahrenheit,
Aktionskarte, Widget-Einstellungen.

## Entscheidungen
- Deutscher Wetterdienst direkt: gewerblich nutzbar, ohne Schlüssel und Vertrag. Kostenlose Dienste
  schließen das aus, werden privat betrieben oder bekämen die Koordinaten der Unterkunft.
- Der Betreiber wählt die Station selbst: Die nächste kann auf einem Berg liegen.
- Das Widget folgt der Wetterkarte des KI-Entwurfs der Startseite: Stunden statt Tage.
- Keine Warnungen: Wer sie zeigt, muss sie sofort und vollständig zeigen; das kann eine Box, die
  offline sein darf, nicht zusagen.
