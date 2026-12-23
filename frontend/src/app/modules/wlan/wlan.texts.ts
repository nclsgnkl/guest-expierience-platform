import type { Localized } from '../../core/modules/module-api';

/** The module's own UI texts (`docs/design/screens-inhouse/wlan.md`). */
export const WLAN_TEXTS = {
  network: { de: 'Netzwerk', en: 'Network' },
  password: { de: 'Passwort', en: 'Password' },
  open: { de: 'Offenes Netz, kein Passwort nötig.', en: 'Open network, no password needed.' },
  hidden: {
    de: 'Verstecktes Netz: Es erscheint nicht in der WLAN-Liste. Von Hand über „Netzwerk hinzufügen“ verbinden und den Namen genau so eingeben.',
    en: 'Hidden network: it is not shown in the Wi-Fi list. To connect manually, use “Add network” and enter the name exactly as shown.',
  },
  scan: { de: 'Mit der Handykamera scannen', en: 'Scan with your phone camera' },
  qr: { de: 'QR-Code zum Verbinden mit dem WLAN', en: 'QR code to connect to the Wi-Fi' },
} satisfies Record<string, Localized<string>>;

export type WlanTexts = Record<keyof typeof WLAN_TEXTS, string>;
