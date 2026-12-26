# Instanz-Identität & öffentliche Zertifikate

## Eigenes Zertifikat der Box
- Die Box ist ihre eigene Zertifizierungsstelle (20 Jahre gültig). Wer deren Zertifikat einmal installiert hat, Tablet
  oder Gerät des Gastgebers, vertraut der Box dauerhaft.
- Ihr Serverzertifikat gilt 800 Tage: Apple-Geräte lehnen nach unserem Kenntnisstand mehr als 825 ab. Die Box erneuert
  es von selbst, wenn weniger als ein Jahr übrig ist, es länger als 825 Tage gilt oder sich ihre Adresse ändert; geprüft
  wird bei jedem Start und täglich. An den Geräten ist dafür nichts zu tun.
- Misslingt die Erneuerung, läuft die Box mit dem bisherigen Zertifikat weiter und vermerkt es im Protokoll.

## Registrierung mit öffentlichem Zertifikat
**Geplant, nicht gebaut.** Eine Box kann sich freiwillig registrieren und bekommt einen eigenen Namen mit öffentlich
gültigem Zertifikat.

- Die Box erzeugt ein Schlüsselpaar, das sie nie verlässt.
- Der Manager startet die Registrierung; sie ist umkehrbar.
- Das Zertifikat wird automatisch erneuert. Läuft es ab, gilt wieder das selbstsignierte.
- Ohne Registrierung funktioniert alles wie bisher; das bleibt der Standard.

## Nicht enthalten
- Der Registrierungsserver, das Relay, eine Oberfläche.
