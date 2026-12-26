# Unterkunft konfigurieren (Manager-API)

## Ziel
Eine neue Unterkunft wird nur durch Konfiguration eingerichtet, ohne Codeänderung.

## Verhalten
- Verwaltet werden: Unterkunft (genau eine je Instanz), Zimmer, Menü, Aktionskarten, Widgets, Aufenthalte, Bilder.
- Texte sind mehrsprachig und dürfen Platzhalter enthalten; beim Speichern werden unbekannte Platzhalter und eine leere Fassung in der Hauptsprache abgelehnt. Hauptsprache kann deshalb nur werden, was alle Texte schon hat; die Manager-Oberfläche nennt die fehlenden und führt hin.
- Zimmer und Aufenthalte mit einem Startwert, den die Unterkunft nicht mehr anbietet ([appearance-and-language.md](appearance-and-language.md)), lassen sich weiter speichern; dabei entfällt er. Bietet sie ihn vorher wieder an, gilt er wieder.
- Drei Farben prägen Symbole und ihre Flächen, nie Texte oder den Hintergrund. Vor einem zu hellen Ton warnt die Manager-Oberfläche, abgelehnt wird er nicht.
- Die Unterkunft hat übliche Uhrzeiten für An- und Abreise in ihrer Ortszeit, ab Werk 15:00 und 11:00. Neue Aufenthalte beginnen in der Manager-Oberfläche damit, vorhandene ändern sich nicht. Wer die Unterkunft speichert, ohne sie anzugeben, lässt sie unverändert.
- Fotos dreht die Box beim Hochladen richtig herum und entfernt alles, was außer dem Bild in der Datei steht, z. B. den Aufnahmeort. Neu komprimiert sie nur, was gedreht oder verkleinert werden muss oder sich anders nicht bereinigen lässt.
- Bilder sind JPEG oder PNG bis 10 MB. Ein größeres JPEG verkleinert die Manager-Oberfläche vor dem Hochladen; für ein HEIC-Foto sagt sie, was zu tun ist.
- Zu jedem Bild gehören Dateiname, Datum, ein kleines Vorschaubild und wo es verwendet wird: Logo, Hausbild, Zimmer oder ein Bereich. Löschen lässt sich nur, was nirgends verwendet wird.
- Eine frische Installation ist ohne manuelle Datenbankarbeit nutzbar.

## Nicht enthalten
- Die Manager-Oberfläche ist im Bau ([manager-frontend.md](manager-frontend.md)); Menü, Aktionskarten und Widgets gehen bis dahin nur über die API.
