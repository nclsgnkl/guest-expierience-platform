# Plan: Update-Kanal

Verhalten: `update-channel.md`. Quelle: `attic/update-channel/` (kurz „Attic“, Anleitung `RESTORE.md`). Keine neue Abhängigkeit.
Jeder Block ist ein `dev`-Lauf. **[Besitzer]** wartet auf ihn, alles andere geht ohne ihn. Zweige gestapelt, PR gegen den vorigen:
`release/alpha` ← `feature/update-channel` (PR 1) ← `feature/update-channel-ci` (PR 2) ← `feature/update-channel-updater` (PR 3).

## Gilt für alle Blöcke
- **Ohne Schlüssel zu:** Produktivschlüssel liefert nur der Besitzer, nie erfinden, auch nicht den alten Satz aus dem Attic nehmen. Je Kanal
  eine Datei `backend/app/src/main/resources/update/<kanal>-public-keys.pem` (Schlüssel 1 aktiv, 2 offline). Fehlt sie, startet die App
  normal und meldet `no-trusted-keys`; `install.sh` und Updater brechen ab. Tests nehmen die Testschlüssel unter `src/test/resources/update/`.
- **Vertrauen:** Kanal der App aus `GXP_UPDATE_CHANNEL` (`int`|`stable`, Standard `stable`), des Updaters aus `/etc/gxp`, nie aus der App.
  Erneuerte Schlüssel merkt sich nur der Updater. Die App kennt nur die im Image; sie prüft die Zeile `trustedKeys` nur auf ihre Form.
- **Zeit ab Veröffentlichung, ungünstigster Fall:** API-Cache 60* + Prüfung 75 (Takt 60, Anfrage 15) + Timer 31 + Vorlauf 15* + Download 60* +
  Sicherung 5 (Dump gemessen 0,67 s, dazu ganz lesen) + Start 60* = **306 s, gut 5 min**; als `applied` gemeldet nach 336 s. (* angenommen.)
  Bis 10 min bleiben 294 s: Der Download darf rund 350 s dauern, oder der Cache 5 min (dann 546 s).
  Nicht mitgezählt: Bis zur Veröffentlichung braucht die CI rund 10 min, bei Änderungen an Updater, `compose.yaml` oder Migrationen rund 40.

## PR 1 Backend
**1a Zurückholen**
- [x] Dateien per `git mv` nach `RESTORE.md`, auch `backend/updater/` und `tools/update/`; Fragmente (Contract, Properties, Audit, Dockerfile, Compose,
      `.gitignore`) einsetzen, alte Verweise (REQ, D, review) raus. `signing-public-keys.pem` löschen
- [x] Nur `V8__update_channel.sql` kommt zurück, als `V29`; keine V30, kein Feld für Schlüssel, V1 bis V28 unberührt (entgegen `RESTORE.md`).
      `backend/CLAUDE.md`: statt „Nothing is deployed yet“ gilt, dass angewandte Migrationen nie mehr geändert werden
- [x] Tests: `MigrationTest` (29), `AuditCoverageTest` (32), `ContractSecuredOperationsDeniedTest` (71/65), `ScheduledJobInventoryTest`, alle aus dem Attic
**1b Kanal, Schlüssel, Ablage**
- [x] Schlüssel je Kanal, Rotation aus der App entfernen. Tests: int-Signatur auf `stable` abgelehnt, auch wenn das Manifest „stable“ sagt; unbekannter Kanal
      startet nicht; fehlende Datei → `no-trusted-keys`, App bereit; `SigningKeyResourceTest`: je Datei zwei Schlüssel, keiner in beiden, kein privater im Repo
- [x] `GXP_UPDATE_TOKEN` (optional). Mit Token ist `GXP_UPDATE_BASE_URL` = `https://api.github.com/repos/<konto>/<repo>/contents`, Header `Authorization: Bearer`
      und `Accept: application/vnd.github.raw+json`. Gesendet nur per https an den festen Host `api.github.com` (Property, im Test Loopback), sonst gar keine
      Anfrage; Umleitungen nie folgen. 401 und 403 → `token-rejected`, 403/429 wegen Limit und 404 → `http-error`. Ohne Token wie bisher
- [x] Tests (`ManifestClientTest`, `UpdateApiTest`): Umleitung auf zweiten Server bekommt nichts; Token fehlt in Log, Antwort und Protokoll, auch bei Fehlern
**1c Ablauf**
- [x] Kanal `int` prüft jede Minute ohne Zufallspause und fordert sofort an; `stable` wie bisher. Log nur, wenn sich das Ergebnis ändert
- [x] Nur ein geprüftes Manifest ändert das vorgemerkte; `unreachable`, `http-error`, `token-rejected`, `too-large`, `invalid-signature` lassen es stehen.
      Vorgemerktes zählt nur, wenn es neuer als die laufende Version ist und Kanal und Signatur noch passen (sonst bietet die Box die eigene Version an)
- [x] Nach `pull-failed`, `disk-full`, `backup-failed`, `interrupted` neuer Auftrag: int nach 15 min, stable nächste Nacht; nie nach Rollback. Ein Auftrag von Hand ist
      erledigt, wenn `lastRequestedAt` gleich ist, und wird dann gelöscht (heute sperrt eine Zeit in der Zukunft). Tests: `ReconcileTest`, `UpdateCheckTest`
**1d Drumherum**
- [x] `FactoryResetTest`: danach „automatisch“ und 4:00. `factory-reset.md`: Sicherungen des Update-Kanals bleiben, enthalten Gastnamen und WLAN-Passwort,
      vor der Weitergabe von Hand löschen. Neue Einträge im Protokoll der Manager-App benennen (`log.model.spec.ts`)
- [x] `backend/README.md` („Updating this box“), `docs/backend/specification.md`, `remote-operations.md`: nicht mehr stillgelegt
- [ ] **[Besitzer]** PR 1 mergen; geht ohne Schlüssel, der Kanal bleibt aus

## PR 2 CI
**2a Version**
- [x] `<Version im Pom>-<n>` einmal bestimmen (`tools/update/release-version.sh`, zählt ab der letzten Änderung der Version aus der Git-Historie), in `package` per
      `-Dquarkus.application.version`, in `publish` als Tag, das nur `release/**` setzt; nur ein aktiver `release/**`-Zweig. Prüfung: Startzeile der frischen Box nennt sie
- [x] „A new box starts with it“ meldet sich als Manager an und verlangt `not-configured`
**2b Manifest-Job** (Probe mit Testschlüssel und lokalem Git-Ziel, ohne echte Zugänge)
- [x] `tools/update/publish-manifest.sh`: nutzt `sign-manifest.sh`, ein Commit mit Manifest und Signatur. Bricht ab, wenn der Schlüssel nicht in `int-public-keys.pem`
      steht oder die veröffentlichte Version gleich oder höher ist. Probe in der CI: höher geht; gleich, niedriger, fremder Schlüssel nicht
- [x] Job nur für `release/**`, erst mit Repo-Variable `INT_MANIFEST_PUBLISH`: `contents: read`, Environment `int-release`, eigene Concurrency-Gruppe über alle Zweige, nie
      abbrechen; außer `actions/checkout` keine Action; Schlüssel nur in Temp-Datei; Deploy-Key; GitHubs Host-Key fest im Repo. Digest aus `publish`
- [x] Zusammenfassung warnt, wenn sich `backend/compose.yaml` oder `backend/updater/` geändert hat: von Hand auf die Box
**2c Selbstprüfung und Anleitung**
- [x] Schritt aus 2a mit Repo-Variable `INT_MANIFEST_CHECK` gegen das echte Int-Manifest: `release/**` verlangt `no-update`; ein PR lässt auch
      `update-available` zu, weil inzwischen ein höherer Lauf veröffentlicht haben kann. Braucht einen eigenen Lesetoken als Secret
- [x] README für den Besitzer: alle Schritte aus 2d und 3e; Ablaufdaten beider Token; Registry-Token nur „classic“, `read:packages` gilt fürs ganze Konto; nach einer
      Erneuerung mit dem Offline-Schlüssel signieren, bis jede Box den neuen Satz hat; Umbau von Daten immer als Flyway-Migration; Sicherungen vor Weitergabe löschen
**2d [Besitzer]** (Befehle: `tools/update/README.md`)
- [ ] Je Kanal zwei Schlüsselpaare auf dem eigenen Rechner (`gen-signing-key.sh`), öffentliche Hälften ins Repo; privates Repo nur für das Int-Manifest, Deploy-Key
      mit Schreibrecht, zwei Lesetoken (Box, CI: nur dieses Repo, nur Inhalte lesen); Secrets und Environment auf `release/**` beschränkt
- [ ] Offen: Bleibt das Repo öffentlich (Stand 28.12.2026, das Image ist es auch)? Öffentlich geht das Environment in jedem Tarif, privat erst ab GitHub Pro. Sonst kann
      jeder gepushte Zweig den Int-Schlüssel lesen; das Risiko nimmt er dann bewusst an
- [ ] Datei ändern und alle 10 s über die API lesen: Cache messen, Zeitrechnung oben berichtigen. Mergen, `INT_MANIFEST_PUBLISH`, nach dem ersten Manifest `INT_MANIFEST_CHECK`

## PR 3 Updater (`backend/updater/gxp-updater.sh`)
**3a Proben in der CI** (zuerst: sie brauchen root, das hat `dev` lokal nicht)
- [x] Eigener Job mit dem Image aus `package`: nur bei Änderungen in `backend/updater/`, `backend/compose.yaml` oder den Migrationen; alle grün
**3b Zustand und Auftrag**
- [x] Reihenfolge: Sperre, eigener Zustand, Fortsetzen, dann Schlüssel und Auftrag. Erledigt ist ein Auftrag nur bei gleichem `requestedAt` (heute `<=`);
      eine Datei mit neuem `applyNotBefore` und gleichem, noch nicht erledigtem `requestedAt` gilt und läuft einmal. Eine zurückgerollte Version merkt er
      sich selbst und lehnt sie bei `auto` ab, mit `attemptedVersion` und einem Code außerhalb der vier unten. Fehler beim Spiegeln von `state.json`
      (etwa ein Verzeichnis dort) beenden den Lauf nie. Das Ablehnen ist Pflicht: Ist `state.json` unlesbar, fordert die App die zurückgerollte Version
      wieder an. Test mit abgeschnittener `state.json`
- [x] `state.json` bei jedem Versuch, auch `disk-full` und `interrupted`: `lastRequestedAt` (genaue Kopie), `attemptedVersion`, `updatedAt` (ab da zählt
      die App die 15 min). `pull-failed`, `disk-full`, `backup-failed`, `interrupted` nur, wenn nie getauscht wurde; jeder andere Code heißt: kein neuer
      Versuch von selbst. Neu: `rolledBackVersion` (Version oder `null`), bleibt über spätere Versuche und `config-failed`; auch in Fixtures und `parse.sh`
- [x] Kanal im Manifest muss der eigene sein. `sync` vor jedem Umbenennen, auch der `.env`. Tests: `parse.sh`, `smoke-apply.sh` je Fall
**3c Sichern und Zurückspielen**
- [x] Platz prüfen (3 GB, sonst `disk-full`), laden, dann sichern: ohne Daten von `transit_*` und `surroundings_tile`, unter vorläufigem Namen, ganz lesen
      (`pg_restore -f /dev/null`; `--list` übersieht abgeschnittene), sync, umbenennen. Höchstens fünf, 30 Tage, auch ohne Update; nie die eines laufenden Versuchs
- [x] Rollback: neue App stoppen, auf das Ende ihrer Datenbanksitzungen warten (60 s, dann beenden), `flyway_schema_history` auf `version`, `checksum`, `success` vergleichen
      (`installed_on` ändert ein Werksreset). Geändert → sofort zurückspielen, sonst altes Image, und erst wenn das nicht gesund wird, zurückspielen
- [x] Zurückspielen in einer Transaktion: `BEGIN`, `gxp_factory_reset` und `public` löschen, `public` anlegen, `pg_restore -f -`, `COMMIT` an `psql -v ON_ERROR_STOP=1`. `COMMIT` nur
      nach Erfolg, sonst `\.` und ein absichtlicher SQL-Fehler. Nicht `psql -1`: Das schreibt bei abgerissener Eingabe die halbe Datenbank fest (nachgestellt).
      Fehler → `rollback-failed`, nie „zurückgerollt“
- [x] `rehearse-rollback.sh`: C neue Migration (über `GXP_REHEARSAL_AFTER_DUMP` nachgestellt; die Registry-Probe heißt heute auch „C“, umbenennen),
      App wird nicht gesund → Daten da, `transit_*` leer, App bereit; bei 30 und 70 % abgeschnittene Sicherung → Datenbank unverändert
**3d Fortsetzen**
- [x] Vor dem Tausch und vor jedem weiteren Schritt speichern: Phase, voriges Image, Name der Sicherung, Schema-Historie. Vor dem Tausch abgebrochen → `interrupted`;
      danach ab der Phase weiter, ein Zurückspielen von vorn. Geht ohne `desired-update.json` (die App löscht sie bei `in-progress`) und ersetzt ein
      liegen gebliebenes `in-progress`. Voriges Image aus dem Zustand, nicht aus der `.env`. Am Ende ist die App gestartet,
      außer die Datenbank ist leer oder unlesbar: Dann bleibt sie aus, sonst richtet sie sich über den verlorenen Daten neu ein. Antwortet die Datenbank nur
      gerade nicht: warten (300 s), sonst macht der nächste Lauf in derselben Phase weiter. Schluss ist nach 3 Abbrüchen der neuen Version, 10 des Rückwegs
- [x] Proben D (`kill -9` nach dem Tausch) und E (`kill -9` im Zurückspielen, große Tabelle): nächster Lauf bringt es zu Ende, Daten vollständig, App bereit
**3e Installation**
- [x] Timer `OnBootSec=30s`, `OnUnitInactiveSec=30s`, `AccuracySec=1s`, keine Path-Unit; `LogLevelMax=notice`, eigene Zeilen mit `<5>`. `rehearse-systemd.sh`: Leerläufe ohne Journalzeile
- [x] `install.sh --channel int|stable --current-version` (beide Pflicht): gleicher Kanal in der `.env`, Registry-Anmeldung über `DOCKER_CONFIG=/etc/gxp/docker` (root, 0700/0600), Volume da.
      Gesund-Frist 300 s (Pi 4), Summe der Fristen neu rechnen (rund 164 min, `TimeoutStartSec=3h` bleibt). Alte Images nur dieses Repos entfernen. Test: `smoke-apply.sh`
- [ ] **[Besitzer]** Int-Box: `compose.yaml`, `.env`, Token, erstes Image von Hand, `install.sh`. Guter Merge landet allein; Download und Start messen, Zeitrechnung berichtigen
- [ ] **[Besitzer]** `release/probe`, das nur auf arm64 nicht startet (sonst hält die CI es auf), einmal ohne, einmal mit Migration: vorher angelegtes Zimmer ist noch da. Zweig löschen
- [ ] Danach Rest des Attic und diesen Plan löschen

**Erst vor der ersten Kundenbox:** Updater holt das Manifest selbst · Versionsprüfung für `compose.yaml` · eigenes GitHub-Konto · eigene Domain
