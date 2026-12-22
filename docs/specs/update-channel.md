# Update-Kanal

**Gebaut, aber stillgelegt.** Liegt in `attic/update-channel/`, Wiederherstellung: `RESTORE.md` dort. Bis dahin wird die Box von Hand vor Ort aktualisiert.

## Ziel
Boxen ohne Fernzugriff erhalten Updates, sobald es mehr als eine gibt.

## Verhalten
- Die Box fragt selbst nach; nichts verbindet sich zur Box.
- Nur signierte Releases werden angewendet, im Nachtfenster, mit Datensicherung und automatischem Rollback.
- Der Manager kann Updates abschalten, verschieben oder sofort starten.
