import { phosphorWifiHigh } from '@ng-icons/phosphor-icons/regular';

import type { ModuleEditor } from '../../core/modules/module-api';

export const WLAN_EDITOR: ModuleEditor = {
  key: 'wlan',
  name: { de: 'WLAN', en: 'Wi-Fi' },
  icon: phosphorWifiHigh,
  load: () => import('./wlan.component').then((file) => file.WlanComponent),
};
