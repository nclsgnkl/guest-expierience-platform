# Modul-Inhalte

## Ziel
Bereiche zeigen echte Inhalte. Jeder Modultyp hat seine eigene Form und sein eigenes Design.

## Verhalten
- Bisher gibt es genau einen Typ: `info`.
- Ein fehlerhaftes Modul wird weggelassen, der Rest der App läuft weiter.
- Platzhalter in Texten werden beim Speichern geprüft; unbekannte werden abgelehnt.
- Inhalte dürfen sensibel sein (z. B. WLAN) und im Kiosk-Cache liegen.

## Nicht enthalten
- Der Manager kann Modul-Inhalte noch nicht pflegen; sie kommen nur aus den Dev-Testdaten.

## Entscheidungen
- Kein generisches Zeilen-/CMS-Modell. Pflege durch den Manager wäre ein eigenes Feature.
