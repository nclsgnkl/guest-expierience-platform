# Unterkunft konfigurieren (Manager-API)

## Ziel
Eine neue Unterkunft wird nur durch Konfiguration eingerichtet, ohne Codeänderung.

## Verhalten
- Verwaltet werden: Unterkunft (genau eine je Instanz), Zimmer, Menü, Aktionskarten, Widgets, Aufenthalte, Bilder.
- Texte sind mehrsprachig und dürfen Platzhalter enthalten; beim Speichern werden unbekannte Platzhalter und eine leere Fassung in der Hauptsprache abgelehnt.
- Die Unterkunft hat übliche Uhrzeiten für An- und Abreise in ihrer Ortszeit, ab Werk 15:00 und 11:00. Neue Aufenthalte beginnen in der Manager-Oberfläche damit, vorhandene ändern sich nicht. Wer die Unterkunft speichert, ohne sie anzugeben, lässt sie unverändert.
- Fotos dreht die Box beim Hochladen richtig herum und entfernt alles, was außer dem Bild in der Datei steht, z. B. den Aufnahmeort. Neu komprimiert sie nur, was gedreht oder verkleinert werden muss oder sich anders nicht bereinigen lässt.
- Eine frische Installation ist ohne manuelle Datenbankarbeit nutzbar.

## Nicht enthalten
- Die Manager-Oberfläche ist im Bau ([manager-frontend.md](manager-frontend.md)); bis dahin geht es nur über die API.
