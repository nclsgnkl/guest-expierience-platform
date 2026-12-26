# Module und Gäste-WLAN

## Ziel
Bereiche werden durch eigenständige Module mit Inhalt gefüllt. Neue Module (z. B. Smart Home) kommen hinzu, ohne dass der Kern der App von ihnen abhängt. Erstes eigenes Modul:
Gäste und ihr Besuch kommen ohne Nachfragen ins Gäste-WLAN.

## Verhalten

### Module allgemein
- Ein Modul gehört zu genau einem Menüeintrag und ein Menüeintrag zu höchstens einem Modul.
  Es gibt `info`, `wlan`, `transit` (`transit-departures.md`), `weather` (`weather.md`) und `umgebung`
  (`surroundings.md`); Home ist Teil des Kerns und kein Modul.
- Jedes Modul bestimmt Inhaltsstruktur, Verhalten und Design selbst. Was es darüber hinaus mit
  dem Kern teilt (Laden, Startseite, Sprünge), steht in `module-system.md`.
- Ob ein Bereich sichtbar ist und wo er steht, bestimmt allein die Menükonfiguration.
- Ein fehlerhaftes Modul wird weggelassen, der Rest der App läuft weiter. Ein Bereich ohne
  Modul oder ohne Inhalt zeigt den Platzhalter.
- Platzhalter in Texten werden beim Speichern geprüft; unbekannte werden abgelehnt.
- Inhalte dürfen sensibel sein (z. B. WLAN-Passwort), im Kiosk-Cache liegen und auch an
  unbelegte Zimmer übertragen werden. Sie erscheinen nie in Logs oder im Änderungsprotokoll.

### Inhalte pflegen
- Der Betreiber pflegt Modul-Inhalte in der Manager-Oberfläche, die der Umgebung noch über die API.
  Jede Änderung wird protokolliert und erreicht den Kiosk ohne Neuladen.
- Hat inzwischen jemand anderes gespeichert, wird nichts überschrieben. Kann die Box einen Inhalt nicht
  mehr lesen, beginnt der Betreiber nach einer Rückfrage neu; ersetzt wird der alte erst beim Speichern.
- Inhalte können hochgeladene Bilder nennen. Gäste erhalten nur die, die der Bereich zeigt; ein
  genanntes Bild lässt sich nicht löschen.
- Jeder übersetzte Text braucht beim Speichern eine Fassung in der Hauptsprache; andere Sprachen
  fallen darauf zurück. Wird die Hauptsprache später geändert, erscheint die vorhandene Fassung.
  `info` fasst höchstens 10 sortierbare Zeilen mit je höchstens 240 Zeichen je Text. Die Zeichengrenzen
  gelten für die Eingabe; mit ausgefüllten Platzhaltern darf ein Text länger werden.
  Passen die Zeilen nicht auf den Bildschirm, wischt der Gast innerhalb der Liste.
- Die API-Dokumentation (Swagger UI) ist standardmäßig erreichbar, auch produktiv, und lässt
  sich vom Betreiber abschalten. Die Aufrufe selbst bleiben geschützt.

### Gäste-WLAN
- Gilt für die ganze Unterkunft.
- Gepflegt werden: Netzwerkname (1–32 Byte in UTF-8), Sicherheit (WPA oder offen), Passwort
  (mindestens 8 Zeichen, höchstens 63 Byte in UTF-8, nur bei WPA), verstecktes Netz ja/nein, optional ein einzeiliger Hinweis in
  Deutsch und Englisch (je höchstens 240 Zeichen).
- Der Bildschirm zeigt Netzwerkname, Passwort, Hinweis und einen QR-Code zum Verbinden mit
  dem Handy. Umlaute und Sonderzeichen funktionieren. Bei offenem Netz steht dort statt eines
  Passworts, dass keines nötig ist; bei verstecktem Netz, wie man es von Hand hinzufügt.
- Der QR-Code entsteht auf dem Kiosk, ohne Internet, und ist hell wie dunkel scanbar.
- Netzwerkname und Passwort werden nicht übersetzt und genau so übernommen wie eingegeben,
  Leerzeichen eingeschlossen. Das Passwort ist beim Pflegen verdeckt, bis man es zeigt.

## Nicht enthalten
- Keine abweichenden Modul-Inhalte je Zimmer oder Aufenthalt.
- Die Plattform richtet das WLAN nicht ein und prüft die Zugangsdaten nicht.
- Kein Nachladen von Modulen zur Laufzeit; Module werden mit der App ausgeliefert.

## Entscheidungen
- Module dürfen künftig je Zimmer oder Aufenthalt variieren. Der Vorrang (Aufenthalt, dann
  Zimmer, dann Unterkunft) wird allein vom Kern bestimmt und erst mit dem ersten Modul gebaut,
  das ihn braucht.
- Module sind keine wiederverwendbaren Bausteine: Braucht ein weiterer Bereich Inhalt, bekommt
  er ein eigenes Modul, auch wenn es einem vorhandenen ähnelt.
- Inhalt je Modul mit fester, geprüfter Struktur; kein generisches Zeilen-/CMS-Modell.
- Swagger ist ab Werk aktiv, weil die API bis zu einer Manager-Oberfläche das einzige
  Pflegewerkzeug ist.
