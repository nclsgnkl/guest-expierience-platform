import type { WlanModuleContentDto } from '@gxp/api-client';
import { phosphorWifiHigh } from '@ng-icons/phosphor-icons/regular';

import type { ModuleEditor } from '../../core/modules/module-api';

export const WLAN_EDITOR: ModuleEditor = {
  key: 'wlan',
  name: { de: 'WLAN', en: 'Wi-Fi' },
  icon: phosphorWifiHigh,
  contents: {
    ssid: { de: 'Netzwerkname', en: 'Network name' },
    security: { de: 'Sicherheit', en: 'Security' },
    password: { de: 'Passwort', en: 'Password' },
    hidden: { de: 'Verstecktes Netz', en: 'Hidden network' },
    note: { de: 'Hinweis für Gäste', en: 'Note for guests' },
  } satisfies Record<keyof WlanModuleContentDto, ModuleEditor['name']>,
  setup: {
    text: {
      de: 'Gäste verbinden sich per QR-Code. Trage dein Gäste-WLAN ein.',
      en: 'Guests connect with a QR code. Enter your guest Wi-Fi.',
    },
  },
  load: () => import('./wlan.component').then((file) => file.WlanComponent),
};
