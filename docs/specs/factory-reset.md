# Auf Werkseinstellungen zurücksetzen

## Ziel
Der Gastgeber beginnt mit der Box von vorn oder gibt sie leer weiter, ohne Kommandozeile und ohne sich auszusperren.
Betroffen ist nur die Anwendung, nie der Raspberry Pi oder sein Betriebssystem.

## Verhalten
- „Auf Werkseinstellungen zurücksetzen“ liegt im Kontomenü und öffnet eine eigene Seite. Sie nennt, was gelöscht wird und
  was bleibt, und warnt mit Namen und Zimmer, wenn gerade Gäste da sind.
- Zurücksetzen verlangt ein Häkchen („lässt sich nicht rückgängig machen“) und das eigene Passwort. Falsche Passwörter
  bremsen die Absenderadresse wie bei der Anmeldung. Von außerhalb des Hauses geht es nie.
- **Gelöscht** wird alles, was seit dem ersten Start dazukam: Unterkunft, Texte und Farben, Zimmer, Aufenthalte samt
  Gastnamen und Gastwahl, Bilder, Menü, Startseite, Inhalte aller Bereiche samt WLAN-Passwort, gekoppelte Bildschirme und
  offene Kopplungen, geladene Fahrpläne, Karten, Orte und Wetterdaten, das Protokoll, der Stand der Einrichtung, alle
  anderen Konten und alle Sitzungen.
- **Es bleiben** das Konto, das zurücksetzt, mit Passwort und zweitem Faktor; die Zertifizierungsstelle und das Zertifikat
  der Box; ihre Adresse und was sonst bei der Installation festgelegt wurde; die installierte Version; die Sicherungen des
  Update-Kanals. Sie enthalten Gastnamen und das WLAN-Passwort: Wer die Box weitergibt, löscht sie vorher von Hand; auch
  das sagt die Seite.
- Danach ist die Box wie nach dem ersten Start: „Meine Unterkunft“, „Zimmer 1“, Texte ab Werk, Updates automatisch um
  4:00 Uhr. Ein angefordertes Update ist vergessen. Das neue Protokoll beginnt mit einem Eintrag, wer wann zurückgesetzt hat.
- Die Box startet dabei neu und ist kurz nicht erreichbar. Die Seite wartet und führt zur Anmeldung; dort gilt das
  bisherige Passwort. Nach dem Anmelden beginnt die Ersteinrichtung (`manager-onboarding.md`).
- Alles oder nichts: Misslingt es, ist nichts gelöscht, und die Übersicht sagt das nach dem Anmelden. Fällt der Strom aus,
  holt die Box das Zurücksetzen beim nächsten Start nach, höchstens dreimal; danach gilt es als misslungen.
- Was noch lädt, wird abgebrochen und schreibt nichts mehr in die frische Box.
- Gekoppelte Bildschirme zeigen bis zu ihrer nächsten Verbindung den letzten Stand. Dann vergessen sie alles und zeigen
  einen neuen Kopplungscode. Das Zertifikat bleibt auf den Tablets gültig, neu gekoppelt wird jedes. Ein Tablet, das
  ausgeschaltet oder ohne WLAN ist, behält seine Daten bis dahin.
- Weder Passwort noch Gelöschtes erscheint in einem Log.

## Nicht enthalten
Zurücksetzen einzelner Teile oder über einen Befehl auf der Box, Sicherung vor dem Löschen, Löschen vorhandener
Sicherungskopien, sicheres Überschreiben des Speichers, Betriebssystem, WLAN und Updates des Raspberry Pi.

## Entscheidungen
- Das eigene Konto bleibt: Das erste Konto entsteht nur bei der Installation, und eine Seite, auf der es der Erste im
  WLAN anlegt, stünde auch Gästen offen. Wer die Box weitergibt, ändert vorher das Passwort und gibt es mit.
- Die Zertifizierungsstelle bleibt: Sie sagt nichts über Haus oder Gäste, und ohne sie müsste jedes Tablet und jeder PC von
  Hand neu vertrauen. Die Box ersetzt sie auch sonst nie von selbst (`instance-identity-and-certs.md`).
- Das Protokoll geht mit: Es nennt Konten und Adressen, und „alles“ soll alles heißen.
- Häkchen und Passwort statt eines abzutippenden Wortes: Das Passwort hält auch den auf, der an einem offenen Browser sitzt.
