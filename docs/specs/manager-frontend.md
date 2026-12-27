# Manager-Oberfläche

## Ziel
Ein Gastgeber mit 1 bis 10 Einheiten richtet seine Unterkunft ohne Technikwissen ein und erledigt den Alltag in wenigen
Schritten. Zweckmäßig vor schön, trotzdem angenehm.

## Verhalten
- Läuft im Browser, ausgeliefert von der Box, ohne Internet. Eingerichtet wird am PC; Aufenthalte und das Koppeln eines
  Bildschirms gehen ebenso gut am Handy. Oberfläche in Deutsch und Englisch, auch mit Tastatur und Vorleser bedienbar.
- Navigation: Übersicht, Aufenthalte, Zimmer & Bildschirme, Gästebildschirm (Startseite, Menü, Begrüßung & Aussehen),
  Bereiche (WLAN, Hausinfos, Abfahrten, Wetter, Umgebung), Unterkunft, Protokoll. Passwort, Sprache, Ersteinrichtung
  (`manager-onboarding.md`), Zurücksetzen (`factory-reset.md`) und Abmelden liegen im Kontomenü.
- Die Übersicht zeigt, wer da ist, wer als Nächstes kommt oder geht, welche Bildschirme sich nicht melden und was noch
  einzurichten ist, jeweils mit dem Weg dorthin.
- Jede Seite hat einen Speichern-Knopf. Gespeichertes gilt sofort; der Bildschirm zeigt es meist binnen 30 Sekunden.
  Wer ungespeichert geht, wird gefragt. Fehler stehen verständlich am Feld, die Eingabe bleibt. Auch was jemand während
  des Speicherns eingibt, bleibt stehen, als noch nicht gespeichert.
- Hat inzwischen jemand anderes dasselbe gespeichert, wird nichts überschrieben: Die Seite sagt es und bietet an, den
  neuen Stand zu laden. In der Umgebung bleiben die eigenen Änderungen dabei erhalten (`surroundings.md`).
- Nach dem Speichern öffnet „Vorschau“ den echten Gästebildschirm eines Zimmers. Dort lässt sich alles ansehen, aber
  nichts für den Gast ändern. Ein leeres Zimmer zeigt Standby oder einen Beispielgast.
- Läuft die Sitzung ab, meldet man sich über der offenen Seite neu an und verliert nichts. Vorher wird gewarnt.
- Das Protokoll sagt in Worten, wer wann was geändert hat, das Neueste zuerst: ein Eintrag je Speichern, mit den Namen
  der geänderten Felder, nie mit Werten. Gelöschtes heißt dort „inzwischen gelöscht“.
- Hat niemand mehr ein gültiges Passwort, setzt ein Befehl direkt auf der Box ein neues.

### Alltag
- Ein Aufenthalt braucht Zimmer, Namen für die Begrüßung, An- und Abreise; wahlweise Startsprache und Startdarstellung.
  Übliche Uhrzeiten kommen aus der Unterkunft, ab Werk 15:00 und 11:00. Es gilt die Ortszeit der Unterkunft.
  Überschneidungen werden mit Namen des anderen Aufenthalts abgelehnt.
- Aufenthalte lassen sich ändern, vorzeitig beenden, löschen und ohne Abreise anlegen. Was der Gast selbst
  eingestellt hat, bleibt bei Änderungen erhalten.
- Koppeln heißt: Code vom Bildschirm eingeben, Zimmer wählen, warten bis er sich meldet. Bildschirme lassen sich
  umbenennen und sperren.

### Einrichten
- Texte werden in Deutsch und Englisch gepflegt, umgeschaltet statt nebeneinander; Platzhalter wie der Gastname werden
  ausgewählt statt getippt.
- Bilder werden dort hochgeladen und gewählt, wo sie erscheinen. Unterkunft zeigt alle mit ihrer Verwendung; nur
  unbenutzte lassen sich löschen.
- Jeder Bereich zeigt, ob er im Menü steht, und bei Daten aus dem Internet Stand und Fehler. Verhindert etwas das
  Abschalten eines Bereichs, nennt die Oberfläche es und führt hin.
- Die Unterkunft gibt den Standard vor. Ein Zimmer darf bei Bild, Startsprache, Startdarstellung, Menü, Karten und Widgets
  abweichen; ein Aufenthalt enthält nur Angaben zum Besuch. WLAN gibt es eines für alle Zimmer. Hausseiten nennen, wie
  viele Zimmer abweichen, das Zimmer listet nur seine Abweichungen und führt jede „Zurück zum Hausstandard“.

## Nicht enthalten
Kontenverwaltung und zweiter Faktor, Entwürfe, Zugriff von außen, Kalender-Abgleich (Airbnb,
Booking) und mit ihm das Stornieren, Inhalte der Bereiche je Zimmer oder Aufenthalt, eigene Bereiche oder Karten,
Rechte je Konto, Übersetzung.

## Entscheidungen
- Sofort gültig statt Entwurf und Freigabe: Ein Gastgeber arbeitet allein, die Vorschau genügt als Kontrolle.
- Vorschau ist die echte Gäste-App, kein Nachbau: So kann sie nicht abweichen.
- Aufenthalte zunächst von Hand; ein Kalender-Abgleich soll sie später ohne Umbau liefern können.
- Vergangene Aufenthalte bleiben samt Gastnamen gespeichert; von selbst gelöscht wird vorerst nichts.
- Eigene Vorhaben für später: Smart Home je Zimmer, ein Türcode je Aufenthalt.
- „Hausinfos“ heißt für Gäste „Info“: Das bleibt so, die Seite nennt den Namen aus dem Menü daneben.
