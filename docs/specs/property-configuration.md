# Unterkunft konfigurieren (Manager-API)

## Ziel
Eine neue Unterkunft wird nur durch Konfiguration eingerichtet, ohne Codeänderung.

## Verhalten
- Verwaltet werden: Unterkunft (genau eine je Instanz), Zimmer, Menü, Aktionskarten, Widgets, Aufenthalte, Bilder.
- Texte sind mehrsprachig und dürfen Platzhalter enthalten; beim Speichern werden unbekannte Platzhalter und eine leere Fassung in der Hauptsprache abgelehnt.
- Eine frische Installation ist ohne manuelle Datenbankarbeit nutzbar.

## Nicht enthalten
- Eine Manager-Oberfläche gibt es noch nicht, nur die API.
