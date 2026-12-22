# Instanz-Identität & öffentliche Zertifikate

**Geplant, nicht gebaut.**

## Ziel
Eine Box kann sich freiwillig registrieren und bekommt einen eigenen Namen mit öffentlich gültigem Zertifikat.

## Verhalten
- Die Box erzeugt ein Schlüsselpaar, das sie nie verlässt.
- Der Manager startet die Registrierung; sie ist umkehrbar.
- Das Zertifikat wird automatisch erneuert. Läuft es ab, gilt wieder das selbstsignierte.
- Ohne Registrierung funktioniert alles wie bisher; das bleibt der Standard.

## Nicht enthalten
- Der Registrierungsserver, das Relay, eine Oberfläche.
