# Offline-Verhalten

## Ziel
Der Gast sieht seine Infos auch, wenn das Backend nicht erreichbar ist.

## Verhalten
- Der Kiosk zeigt den letzten bekannten Stand mit einem dezenten Hinweis.
- Nach 60 Minuten ohne Kontakt (in der Entwicklung kürzer) wird daraus ein Banner mit Verweis an den Gastgeber. Inhalte bleiben sichtbar.
- Ohne jeden Stand erscheint eine Verbindungsseite; die Verbindung stellt sich selbst wieder her.

## Entscheidungen
- Der Cache darf alles enthalten, was der Gast ohnehin sehen darf, auch WLAN-Passwort und Türcode.
- Er enthält nie etwas, das weiter reicht als das Gerät (Tokens, Schlüssel, Daten anderer Zimmer).
- Bei Verlust eines Kiosks müssen die angezeigten Codes geändert werden.
