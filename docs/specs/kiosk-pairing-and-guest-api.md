# Kiosk-Kopplung & Gastzugriff

## Ziel
Ein Bildschirm bekommt genau die Daten seines Zimmers und nie die eines anderen.

## Verhalten
- Der Kiosk zeigt einen kurzlebigen Code, der Manager bestätigt ihn für ein Zimmer, der Kiosk erhält sein Token genau einmal. Wer den Code abliest, kommt nicht an das Token.
- Token werden nur gehasht gespeichert und sind widerrufbar.
- Das Zimmer ergibt sich ausschließlich aus dem Token.
- Für die Vorschau in der Manager-Oberfläche gibt es ein eigenes Token: höchstens 30 Minuten, für ein Zimmer, nur zum Lesen. Es endet mit der Sitzung des Managers und ist kein Bildschirm in der Geräteliste.
- Ist das Zimmer nicht belegt, erscheint der Standby-Bildschirm ohne jede Angabe zum Aufenthalt. Der Wechsel passiert ohne Neuladen.
- HTTPS immer; die Instanz erzeugt ihre eigene CA, die einmalig auf dem Kiosk installiert wird.
