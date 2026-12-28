# Update-Kanal

## Ziel
Eine Box aktualisiert sich selbst, ohne Fernzugriff und ohne Handgriff vor Ort. Ein kaputtes Release macht sie von selbst
rückgängig.

## Verhalten
- Die Box fragt selbst nach einer neuen Version; nichts verbindet sich zu ihr. Die Anfrage nennt weder Haus noch Version.
  Ohne Internet läuft die Box unverändert weiter; eine schon gefundene neue Version bleibt vorgemerkt. Wer Docker auf der Box
  anhält, hält auch die Updates an; sie gehen weiter, sobald er es wieder startet.
- Jede Box gehört zu einem Kanal: **int** für die eigene Testbox, **stable** für Kundenboxen. Er wird bei der Installation
  festgelegt und lässt sich weder in der App noch über das Netz ändern.
- **int** bekommt jeden Stand, der auf einen Release-Zweig gelangt, und installiert ihn sofort: höchstens 10 Minuten nach der
  Veröffentlichung läuft er, auch tagsüber. **stable** bekommt nur, was von Hand freigegeben ist, und installiert es nachts
  zur eingestellten Uhrzeit (ab Werk 4:00 Uhr Ortszeit).
- Eine Version wie `1.0.0-23` besteht aus der Produktversion, die nur der Besitzer ändert, und der Nummer des Stands, die mit
  jeder neuen Produktversion wieder bei 1 beginnt. Installiert wird nur, was mit einem Schlüssel des eigenen Kanals signiert und
  neuer als die laufende Version ist: für int genügt ein höherer Stand, stable braucht eine höhere Produktversion, auch wenn der
  Manager es anstößt. Verlangt das Release eine Mindestversion, muss die laufende sie erreichen. App und Installationsdienst
  prüfen das unabhängig voneinander; im Zweifel gilt der Dienst. Ohne Schlüssel oder ohne Adresse der Ablage gibt es keine
  Updates, auch kein schon gefundenes.
- Ablauf: herunterladen, Datenbank sichern, neue Version starten, prüfen. Die Gästebildschirme sind dabei etwa eine Minute ohne
  Verbindung und zeigen den letzten Stand.
- Wird die neue Version nicht binnen 5 Minuten gesund, kehrt die Box zur vorigen zurück; so lange fehlt den Gästebildschirmen
  die Verbindung. Hat das Release die Datenbank schon umgebaut, spielt sie auch die Sicherung zurück. Fällt mittendrin der
  Strom aus, bringt sie das nach dem Start zu Ende; ist die Datenbank danach verloren und die Sicherung nicht einzuspielen,
  bleibt die App aus. Stürzt eine Version erst ab, nachdem sie eine halbe Minute gesund lief, kehrt die Box nicht mehr von
  selbst zurück.
- Beim Zurückspielen geht verloren, was seit der Sicherung geändert wurde, meist nur wenige Minuten. Ist sie älter als ein Tag
  oder ihr Alter unklar, ersetzt sie nur noch eine leere Datenbank; sonst entscheidet der Besitzer, und bis dahin bleibt die App
  aus, wenn die vorige Version auf den Daten nicht läuft. Fahrplan und Karte sind nicht in der Sicherung; die Box lädt sie neu,
  bis dahin fehlen Abfahrten und Kartenbild. Wer das automatische Laden der Karte abgeschaltet hat, stößt es selbst an.
- Bis zur ersten produktiven Version (Alpha) darf ein Release die Migrationen ersetzen. Auf der Datenbank eines früheren startet
  es nicht und ändert nichts daran: Die Box kehrt zur vorigen Version zurück, auch bei jedem weiteren Release, bis der Besitzer
  die Datenbank von Hand neu aufsetzt; dabei gehen alle Daten verloren. Ab der ersten produktiven Version wird keine
  ausgelieferte Migration mehr geändert.
- Eine zurückgerollte Version versucht die Box nicht noch einmal von selbst; die nächste höhere schon. Kam es gar nicht erst zum
  Wechsel (Download, Speicherplatz, Sicherung), versucht sie es wieder: int nach 15 Minuten, stable in der nächsten Nacht.
- Der Manager kann automatische Updates abschalten, die Uhrzeit ändern, sofort suchen und sofort installieren. Er sieht die
  laufende und die verfügbare Version, wie der letzte Versuch ausging und ob der Zugang zur Ablage abgelaufen oder abgelehnt ist.
  Was er ändert oder anstößt, steht im Protokoll. Erscheint nach „sofort installieren“ noch eine neuere Version, bevor es
  losgeht, verfällt der Klick, und die neuere wartet auf die Nacht (int installiert sie sofort). Lässt sich ein vorgemerkter
  Auftrag nicht an neue Einstellungen anpassen, meldet die Box einen Fehler und holt es nach; gespeichert sind sie trotzdem.
- Sicherungen enthalten Gastnamen und das WLAN-Passwort. Es bleiben höchstens fünf, keine länger als 30 Tage. Misslingt der
  Rückweg, bleibt die Sicherung dieses Versuchs darüber hinaus, bis ein späterer Versuch mit einer gesunden App endet oder der
  Besitzer sie freigibt. Von den Versionen bleiben die laufende und die vorige. Anderes auf dem Gerät fasst die Box nicht an.
- Was beim Zurücksetzen auf Werkseinstellungen gilt, steht in `factory-reset.md`.
- Weder Schlüssel noch Zugangsdaten erscheinen in einem Log, einer Antwort oder dem Protokoll.

## Nicht enthalten
Oberfläche in der Manager-App (die Funktionen gibt es nur als Schnittstelle), Benachrichtigung über ein gescheitertes Update,
Updates des Betriebssystems, der Datenbanksoftware, des Installationsdienstes und der Container-Beschreibung (alle von Hand),
Wechsel auf eine ältere Version, Wechsel des Kanals ohne Neuinstallation des Dienstes.

## Entscheidungen
- Getrennte Schlüssel und Ablagen je Kanal: Der Schlüssel von int liegt in der CI. Wer ihn stiehlt, kann eigene Software auf die
  Testbox bringen und steht damit im Heimnetz des Besitzers, aber nie bei einem Kunden. Der von stable kommt nie in die CI.
- Die Ablage von int ist privat und mit einem Zugang lesbar, der nur für sie gilt: Neues ist dort schneller sichtbar.
- Dasselbe Image für beide Kanäle: Kunden bekommen genau das, was auf int lief. Den Kanal bestimmt deshalb die Box.
- Je Kanal zwei Schlüssel, einer davon liegt offline: So lässt sich ein gestohlener ohne Besuch vor Ort sperren.
  Die Schlüssel ändern kann nur der offline liegende, sonst könnte der Dieb ihn aussperren.
- Nach einem Umbau der Datenbank immer die Sicherung: Die alte Version startet auf der umgebauten Datenbank nicht.
- Die Container-Beschreibung kommt nicht über den Kanal: Sie bestimmt, was der Container auf dem Gerät darf.
