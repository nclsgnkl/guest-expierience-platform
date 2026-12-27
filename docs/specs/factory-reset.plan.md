# Plan: Auf Werkseinstellungen zurücksetzen

Verhalten: `factory-reset.md`. Keine neue Abhängigkeit; genutzt wird das vorhandene `restart: unless-stopped`.

## Vorgehen
Vormerken, neu starten, beim Start zurücksetzen, bevor irgendetwas anderes läuft. So gibt es keine Anfragen, Ladevorgänge oder
Caches, die in die frische Box schreiben.
1. `POST /api/manager/factory-reset` mit Passwort: Bremse prüfen, Passwort prüfen, Vormerkung (Konto, Zeit, Adresse, Versuche)
   speichern, `202`, dann beendet sich der Prozess. Docker startet ihn neu.
2. Beim Start, nach den Migrationen und vor allen anderen Startroutinen (erstes Konto, Module, Dev-Daten): Versuch zählen;
   alle Migrationen in ein leeres Schema daneben laufen lassen; dann in **einer** Transaktion Konto samt zweitem Faktor
   übernehmen, ersten Protokolleintrag schreiben, alle alten Tabellen löschen, die neuen an ihre Stelle rücken.
3. Fehler → Transaktion weg, Hilfsschema weg, Vormerkung „misslungen“, Box startet mit den alten Daten. Eigene Zeitgrenzen für
   Sperren und Transaktion, denn eine abgeschossene Datenbankverbindung kann noch kurz Sperren halten.

Gelöscht wird also ohne Liste: Was eine Migration anlegt, auch künftiger Module, ist automatisch dabei.

| Ort | Was | Danach |
|---|---|---|
| PostgreSQL, alle Tabellen | Konfiguration, Bilder, Aufenthalte, Geräte-Token (Hash), Kopplungen, Modulinhalte, geladene Daten, Protokoll, Stand der Einrichtung | wie nach dem ersten Start |
| PostgreSQL, eigenes Konto | Passwort-Hash, TOTP, Wiederherstellungscodes | bleibt |
| Arbeitsspeicher | Sitzungen, Vorschauen, Anmeldebremse, Caches, laufende Ladevorgänge | weg durch den Neustart |
| Temp-Ordner im Container (`gxp-*`) | abgebrochene Downloads | löschen; Orte räumt heute niemand auf |
| Volume `gxp-tls` | CA, Serverzertifikat, Kennwort | bleibt |
| `.env`, Datenbankpasswort, Image | Installation | bleibt; `GXP_ADMIN_PASSWORD` wird nicht gebraucht |
| Update-Kanal | stillgelegt, kein Zustand | – |
| Browser der Tablets | Token, letzter Stand | löscht das Tablet selbst beim ersten 401 |
| Browser der Manager | nur die Sprache | bleibt |

**Sicherheit:** nur `admin`, Passwort wie beim Passwortwechsel gebremst, über den Proxy 403. CSRF greift nicht: Das Token steht nur
im Speicher der Seite und reist als Kopfzeile, es gibt keine Cookies und kein CORS. Logs nennen nur Schritt und Fehlerklasse.

## Screens (Vorlage für das Mockup, je 1280 und 390 px)
**E Seite** (`/factory-reset`, letzter Eintrag im Kontomenü vor „abmelden“). „Auf Werkseinstellungen zurücksetzen“. Zwei Listen:
„Das wird gelöscht“ (Unterkunft, Zimmer und Aufenthalte · Texte, Bilder und Farben · WLAN und alle anderen Bereiche · alle
gekoppelten Bildschirme · Protokoll und andere Konten) und „Das bleibt“ (dein Konto „{user}“ mit seinem Passwort · das Zertifikat:
Tablets und PCs vertrauen der Box weiter · der Raspberry Pi selbst). Warnung nur mit Gästen: „Gerade da: {Gast} ({Zimmer}). Ihr
Bildschirm zeigt danach nur noch einen Kopplungscode.“ Häkchen „Ich weiß, dass sich das nicht rückgängig machen lässt.“, Feld
„Dein Passwort“, Knopf „Alles löschen und neu beginnen“ (Warnfarbe, erst mit Häkchen und Passwort aktiv), „Abbrechen“. Fehler am
Feld: „Das Passwort stimmt nicht.“, gebremst „Wieder möglich in {time}“.
**F Warten**, ganze Seite, ohne Navigation: „Die Box wird zurückgesetzt und startet neu.“ „Lass sie am Strom. Danach meldest du dich
mit deinem bisherigen Passwort an.“ Nach 3 Minuten: „Das dauert länger als üblich. Trenne die Box kurz vom Strom; sie macht dann
von selbst weiter.“
**G Anmeldung danach**, Hinweis: „Die Box ist neu gestartet. Melde dich mit deinem bisherigen Passwort an.“
**H Übersicht, misslungen:** „Das Zurücksetzen hat nicht geklappt. Es ist nichts gelöscht.“ mit „Noch einmal versuchen“, „Ausblenden“.

## Blöcke
**0 Mockup** – [ ] E bis H zusammen mit A bis D (`manager-onboarding.plan.md`), **Freigabe abwarten**

**1 Zurücksetzen beim Start** (Backend, geht vor der Freigabe)
- [ ] Zuerst belegen, dass Flyway mit der Konfiguration von Quarkus auch aus dem gepackten Jar in ein zweites Schema migriert
- [ ] Migration für die Vormerkung; Ablauf 2 und 3 mit wählbaren Schemanamen, damit Tests nicht die gemeinsame Datenbank leeren
- [ ] Tests: Ergebnis gleicht einer frischen Datenbank bis auf Konto und Protokolleintrag; unbekannte Zusatztabelle ist weg; Fehler in
      Migration oder Tausch → alles alt, „misslungen“, Start gelingt; Rest eines Abbruchs stört nicht; dritter Versuch ist der letzte;
      Start ohne `GXP_ADMIN_PASSWORD` gelingt

**2 Auslösen** (Backend, nach 1)
- [ ] Vertrag, Passwortprüfung, Neustart hinter einer austauschbaren Stelle, Ergebnis lesen und ausblenden; Wort fürs Protokoll
- [ ] Tests: falsches Passwort → 400 und zählt; gebremst → 429; ohne Token, Geräte-, Vorschau-Token und Proxy abgelehnt; doppelt
      ausgelöst → einmal; Passwort nie im Log (`LogSweep`)
- [ ] Probe im Container: zurücksetzen während ein Fahrplan lädt; `kill -9` beim Tausch; volle Platte; CA danach dieselbe
- [ ] `backend/README.md`, `manager-auth.md` (erstes Konto), `instance-identity-and-certs.md`

**3 Oberfläche** (nach 0 und 2)
- [ ] E bis H. Warten fragt mit dem alten Token: 200 = noch alt, keine Antwort = Neustart, 401 = fertig; dann Seite neu laden
- [ ] Tests: Häkchen und Passwort nötig; Warnung bei Gästen; alle drei Antworten; Box kommt nicht wieder; misslungen
- [ ] Echter Browser und ein gekoppeltes Tablet: zurücksetzen, anmelden, Willkommen erscheint, Tablet zeigt neuen Code
