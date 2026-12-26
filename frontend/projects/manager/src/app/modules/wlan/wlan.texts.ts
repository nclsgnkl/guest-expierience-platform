import type { ModuleTexts } from '../../core/modules/module-api';

export const WLAN_TEXTS = {
  intro: {
    de: 'Gäste sehen Name, Passwort und einen QR-Code zum Verbinden. Das WLAN selbst richtest du am Router ein.',
    en: 'Guests see the name, the password and a QR code to connect. You set up the Wi-Fi itself on the router.',
  },
  ssid: { de: 'Netzwerkname', en: 'Network name' },
  ssidNote: {
    de: 'Genau wie am Router, auch Leerzeichen und Großschreibung.',
    en: 'Exactly as on the router, including spaces and capital letters.',
  },
  ssidMissing: {
    de: 'Gib den Netzwerknamen ein.',
    en: 'Enter the network name.',
  },
  ssidLong: {
    de: 'So lang kann kein WLAN-Name sein. 32 Zeichen passen, Umlaute zählen dabei doppelt, Emojis vierfach.',
    en: 'No Wi-Fi name can be this long. 32 characters fit; accented letters count twice, emojis four times.',
  },
  security: { de: 'Sicherheit', en: 'Security' },
  wpa: { de: 'WPA (mit Passwort)', en: 'WPA (with password)' },
  open: { de: 'Offen (ohne Passwort)', en: 'Open (no password)' },
  openNote: {
    de: 'Der Bildschirm sagt den Gästen, dass sie kein Passwort brauchen.',
    en: 'The screen tells guests that they need no password.',
  },
  password: { de: 'Passwort', en: 'Password' },
  passwordNote: {
    de: 'Das Passwort für Gäste, mindestens 8 Zeichen. Alle Gäste können es am Bildschirm lesen.',
    en: 'The password for guests, at least 8 characters. Every guest can read it on the screen.',
  },
  show: { de: 'Zeigen', en: 'Show' },
  hide: { de: 'Verbergen', en: 'Hide' },
  passwordMissing: {
    de: 'Gib das Passwort ein, oder stelle die Sicherheit auf „Offen“.',
    en: 'Enter the password, or set the security to “Open”.',
  },
  passwordShort: {
    de: 'Ein WLAN-Passwort hat mindestens 8 Zeichen.',
    en: 'A Wi-Fi password has at least 8 characters.',
  },
  passwordLong: {
    de: 'So lang kann kein WLAN-Passwort sein. 63 Zeichen passen, Umlaute zählen dabei doppelt, Emojis vierfach.',
    en: 'No Wi-Fi password can be this long. 63 characters fit; accented letters count twice, emojis four times.',
  },
  spaces: {
    de: 'Beginnt oder endet mit einem Leerzeichen. Es wird so gespeichert.',
    en: 'Begins or ends with a space. It is saved like this.',
  },
  hidden: { de: 'Verstecktes Netz', en: 'Hidden network' },
  hiddenNote: {
    de: 'Der Bildschirm erklärt dann, wie man es von Hand hinzufügt.',
    en: 'The screen then explains how to add it by hand.',
  },
  note: { de: 'Hinweis für Gäste (freiwillig)', en: 'Note for guests (optional)' },
  noteIn: { de: 'Hinweis auf {language}', en: 'Note in {language}' },
} satisfies ModuleTexts;
