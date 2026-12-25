# Offline-Verhalten

## Ziel
Der Gast sieht seine Infos auch, wenn das Backend nicht erreichbar ist.

## Verhalten
- Der Kiosk zeigt den letzten bekannten Stand mit einem dezenten Hinweis.
- Nach 60 Minuten ohne Kontakt (in der Entwicklung kürzer) wird daraus ein Banner mit Verweis an den Gastgeber. Inhalte bleiben sichtbar.
- Ohne jeden Stand erscheint eine Verbindungsseite; die Verbindung stellt sich selbst wieder her.
- Endet der Aufenthalt, während die Box nicht erreichbar ist, wechselt der Kiosk zur Check-out-Zeit
  selbst auf den Standby-Bildschirm und löscht alles zum Aufenthalt und alle Modul-Inhalte. Eine
  Änderung des Aufenthalts in dieser Zeit erfährt er erst, wenn die Box wieder antwortet.

### Laufende Daten der Module
- Es ist eine Notlösung: Bereiche und Widgets zeigen die letzte Antwort der Box, statt zu laden oder
  „gerade nicht verfügbar“ zu melden. Das erscheint nur, wenn nichts Brauchbares gespeichert ist,
  etwa weil der Bereich in diesem Aufenthalt noch nie offen war.
- Gespeichert wird je Bereich die Antwort auf die Grundansicht, je Widget die zu seinen geltenden
  Einstellungen. Eine offene Auswahl bleibt stehen, bis der Gast den Bereich verlässt.
- Bilder und Kartenteile zeigt der Kiosk ohne Box nur, soweit er sie schon geladen hat; was fehlt,
  hält den Rest des Bereichs nicht auf.
- Was davon noch stimmt, beurteilt das Modul; Überholtes zeigt es nicht als aktuell.
- Bedienelemente, die die Box brauchen, sind solange einheitlich sichtbar gesperrt: das Symbol für
  Widget-Einstellungen und jede Auswahl, deren Ergebnis nicht auf dem Kiosk liegt. Navigieren,
  Scrollen, Sprünge und Einträge antippen geht weiter, Sprache und Darstellung auch.
- Bleibt eine Auswahl unbeantwortet, weil die Verbindung gerade abreißt, gilt wieder die vorige.
- Der Hinweis oben gilt für alles; Module wiederholen ihn nicht.
- Erreicht nur die Box ihre Quelle im Internet nicht, ist das für den Kiosk keine Störung: Sie
  antwortet aus ihrem Bestand, nichts wird gesperrt, kein Hinweis erscheint.
- Antwortet die Box wieder, ersetzen frische Daten die gespeicherten ohne Ladebildschirm, und die
  Sperren entfallen von selbst. Auswahl, angetippter Eintrag und Scrollstand bleiben.
- Verlängern, Umbenennen und Umziehen sind derselbe Aufenthalt und setzen nichts zurück, auch
  Sprache, Darstellung und offene Bereiche nicht. Ein direkter Gästewechsel wird auch bei gleichem
  Namen erkannt. Gespeichertes, dessen Aufenthalt unklar ist, zeigt der Kiosk nicht.
- Was der vorige Gast noch gewählt hat (Sprache, Darstellung, Widget-Werte), nimmt die Box für den
  nächsten nicht an. Der Kiosk verwirft es und holt sofort den neuen Stand.
- Gelöscht wird bei Check-out, neuem Aufenthalt und Entkopplung, außerdem, wenn der Bereich
  oder das Widget entfällt, der Inhalt sich ändert oder eine neue Version die Daten nicht lesen kann.

## Entscheidungen
- Der Cache darf alles enthalten, was der Gast ohnehin sehen darf, auch WLAN-Passwort und Türcode.
- Er enthält nie etwas, das weiter reicht als das Gerät (Tokens, Schlüssel, Daten anderer Zimmer).
- Wird der Speicher knapp, weichen Moduldaten den Inhalten der Unterkunft.
- Bei Verlust eines Kiosks müssen die angezeigten Codes geändert werden.
