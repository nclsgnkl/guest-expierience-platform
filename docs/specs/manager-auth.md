# Manager-Anmeldung

## Ziel
Nur berechtigte Personen ändern die Konfiguration, auch wenn Gäste im selben WLAN sind.

## Verhalten
- Benannte Konten, alle mit Rolle `admin`. Beim ersten Start wird eines aus Umgebungsvariablen angelegt; ohne Passwort startet die App nicht. Nach dem Zurücksetzen auf Werkseinstellungen bleibt das Konto, das zurückgesetzt hat; die Variablen braucht es dafür nicht (`factory-reset.md`).
- Sitzung läuft nach 10 Minuten Inaktivität ab. Passwortwechsel, Reset oder Deaktivierung beenden die Sitzungen dieses Kontos sofort.
- Ein vergessenes Passwort setzt ein anderes Konto neu oder ein Befehl auf der Box. Den Befehl kann nur ausführen, wer Zugang zur Box hat; über das Netz ist er nicht erreichbar.
- Nach 5 Fehlversuchen in 15 Minuten, auch bei Passwortwechsel und Zurücksetzen auf Werkseinstellungen, wird die Absenderadresse gebremst, nie das Konto und nie global.
- Zweiter Faktor (TOTP mit Wiederherstellungscodes): Pflicht bei Zugriff über den vertrauenswürdigen Proxy (von außen), im LAN nie.
- Ein Audit-Log hält fest, wer wann von wo welches Feld geändert hat, nie den Wert. Aufbewahrung 365 Tage.
