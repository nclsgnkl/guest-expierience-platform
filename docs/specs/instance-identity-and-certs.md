# Instanz-Identität & öffentliche Zertifikate

## Eigenes Zertifikat der Box
- Die Box ist ihre eigene Zertifizierungsstelle (20 Jahre gültig). Wer deren Zertifikat einmal installiert hat, Tablet
  oder Gerät des Gastgebers, vertraut der Box dauerhaft.
- Ihr Serverzertifikat gilt 800 Tage: Apple-Geräte lehnen nach unserem Kenntnisstand mehr als 825 ab. Die Box erneuert
  es von selbst, wenn weniger als ein Jahr übrig ist, es länger als 825 Tage gilt oder sich ihre Adresse ändert; geprüft
  wird bei jedem Start und stündlich. An den Geräten ist dafür nichts zu tun.
- Ging die Uhr der Box bei der Ausstellung falsch, stellt sie das Serverzertifikat neu aus, sobald die Uhr wieder
  stimmt; nach spätestens etwa zwei Stunden gilt es.
- Die Zertifizierungsstelle ersetzt die Box nie von selbst, auch nicht beim Zurücksetzen auf Werkseinstellungen. Fehlt
  das Kennwort zu vorhandenen Schlüsseln, startet sie nicht und verweist auf die Sicherung; gelöscht wird nichts.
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
