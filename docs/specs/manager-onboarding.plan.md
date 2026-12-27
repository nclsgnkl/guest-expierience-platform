# Plan: Ersteinrichtung

Verhalten: `manager-onboarding.md`. Unabhängig von `factory-reset.plan.md`; das Zurücksetzen landet von selbst hier, weil
eine frische Datenbank „neu“ sagt. Keine neue Abhängigkeit, keine Änderung an der Infrastruktur.

## Vorgehen
- **Stand auf der Box:** neues Feature `de.gxp.onboarding`, eine Zeile mit `state` (`new`, `started`, `finished`) und je
  Schritt `done` oder `skipped`. `GET`/`PUT /api/manager/onboarding`, nur `admin`, ohne `If-Match` (der Letzte gewinnt).
  Schlüssel sind freie Kürzel (Muster, Länge und Anzahl begrenzt): Die Schritte kennt nur die Oberfläche, der Kern nennt
  kein Modul. Im `AuditCoverageTest` als „keine Änderung der Konfiguration“ eintragen.
- **Migration** (nächste freie Nummer, heute V27): `new`, wenn die Unterkunft noch „Meine Unterkunft“ heißt und es weder
  Aufenthalt noch Bildschirm gibt, sonst `finished`.
- **Schritte** aus einer Liste im Manager plus `EDITORS`; der Satz eines Bereichs steht als neues Feld bei seinem Editor.
- **Streifen** in der Shell über dem `router-outlet`. Er merkt sich nur, welcher Schritt läuft; „Weiter“ navigiert zuerst
  (die vorhandene Rückfrage bei Ungespeichertem gilt) und speichert den Stand erst, wenn das gelungen ist.
- Schritte 11 und 12 führen auf die Listen `/rooms` und `/stays`, nicht direkt in deren Fenster, die den Streifen verdeckten.

## Screens (Vorlage für das Mockup, je 1280 und 390 px)
**A Willkommen** (`/welcome`, in der Shell). „Willkommen in deiner Verwaltung“. „Wir gehen einmal zusammen durch alles.
Danach weißt du, wo du was einstellst, und dein Gästebildschirm ist fertig.“ Vier Zeilen mit Symbol: „Dein Haus –
Unterkunft, Zimmer, Begrüßung“, „Was Gäste finden – {Bereiche}“, „Der Gästebildschirm – Menü und Startseite“, „Los geht’s –
Tablet koppeln, erster Aufenthalt“. „Du kannst alles überspringen, unterbrechen und später ändern.“ Knöpfe „Einrichtung
starten“ (primär), „Später“. Darunter „Hat jemand anderes die Box installiert? Ändere zuerst dein Passwort.“ mit Knopf
„Passwort ändern“ (vorhandener Dialog). Handy zusätzlich: „Am PC geht es bequemer. Du kannst dort jederzeit weitermachen.“

**B Streifen**, Flächenfarbe wie Hinweise, bleibt beim Scrollen oben. „Schritt 4 von 12 · WLAN“, Marke „Nötig für den ersten
Gast“, Satz, Knöpfe „Überspringen“, „Weiter“ (primär), Symbol „Pausieren“. Bei 6 bis 8 zusätzlich „Braucht Internet.
Fehlt es, hole den Schritt später nach.“ Zustand woanders: „Die Einrichtung wartet bei: WLAN“, Knopf „Zurück zum Schritt“.
Handy: eine Zeile mit „Weiter“, Satz und Rest aufklappbar.
Sätze: 1 Unterkunft „Gib deiner Unterkunft ihren Namen und prüfe Zeitzone und übliche Uhrzeiten.“ · 2 Zimmer „Ab Werk gibt es
„Zimmer 1“. Benenne es um und lege für jede Einheit eines an.“ · 3 Begrüßung & Aussehen „So begrüßt der Bildschirm deine
Gäste. Ersetze den Text ab Werk, ergänze Englisch, Logo, Bild und Farben.“ · 4 WLAN „Gäste verbinden sich per QR-Code. Trage
dein Gäste-WLAN ein.“ · 5 Hausinfos „Was Gäste sonst fragen: Check-out, Müll, Hausregeln.“ · 6 Abfahrten „Suche die
Haltestellen in der Nähe. Das erste Laden kann ein paar Minuten dauern, du kannst schon weitermachen.“ · 7 Wetter „Wähle die
Wetterstation in deiner Nähe.“ · 8 Umgebung „Lege die Lage fest und wähle deine Lieblingsorte.“ · 9 Menü „Schalte ein, was du
eingerichtet hast. WLAN, Abfahrten und Wetter sind ab Werk aus.“ · 10 Startseite „Wähle Karten und Widgets für die erste
Seite. Möglich ist, was im Menü ist.“ · 11 Bildschirm „Tippe auf „Bildschirm koppeln“. Dort steht auch, wie du ein neues
Tablet vorbereitest.“ · 12 Aufenthalt „Lege den ersten Aufenthalt an. Vorher zeigt der Bildschirm Standby.“

**C Einrichtung** (`/setup`, Kontomenü und Ende). Alle Schritte in den vier Gruppen, je „Erledigt“, „Übersprungen“ oder „Offen“
und „Öffnen“. Am Ende darüber: „Geschafft!“ bzw. „Fast fertig. Das hast du übersprungen:“, Vorschau-Knopf, „Im Alltag“:
„Übersicht: wer da ist und was fehlt“, „Aufenthalte: Gäste eintragen, auch am Handy“, „Protokoll: wer was geändert hat“. Knopf
„Einrichtung beenden“, danach „Zur Übersicht“.

**D Hinweis auf der Übersicht.** „Einrichtung: 4 von 12 Schritten erledigt.“ mit „Fortsetzen“ und „Einrichtung beenden“.

## Blöcke
**0 Mockup** (vor jedem Schritt an der Oberfläche)
- [ ] A bis D als Mockup, mit dem Nutzer verfeinern, **Freigabe abwarten**; Bilder nach `docs/design/assets/manager/`, was
      sie nicht sagen nach `screens-manager.md`; englische Texte dazu

**1 Stand auf der Box** (Backend; geht vor der Freigabe)
- [ ] Vertrag, Migration, Feature, `MigrationTest`-Stand; `./mvnw verify`, Client mit einchecken
- [ ] Tests: frisch → `new`; umbenannt, mit Aufenthalt oder mit Bildschirm → `finished`; speichern und lesen; ungültige oder zu
      viele Schlüssel → 400; ohne Anmeldung, mit Geräte- und mit Vorschau-Token abgelehnt

**2 Willkommen und Streifen** (nach 0 und 1)
- [ ] Schrittliste samt Satz je Editor; A und B; Weiterleitung nur von der Übersicht und nur bei `new`
- [ ] Tests: „Später“ öffnet nicht wieder; Ungespeichertes hält den Schritt; woanders und zurück; neues Modul bekommt einen
      Schritt; Lesen oder Speichern des Stands scheitert → Verwaltung normal; Sitzung läuft mittendrin ab

**3 Liste, Abschluss, Übersicht** (nach 2)
- [ ] C, D, Kontomenü; Hinweise der Übersicht erst nach dem Ende
- [ ] Tests: Fortsetzen am zweiten Browser; erneutes Öffnen ändert nichts; Tastatur und Vorleser
- [ ] Echter Browser, PC und Handy: frische Box bis zum fertigen Bildschirm nur über die Einrichtung, einmal ohne Internet
