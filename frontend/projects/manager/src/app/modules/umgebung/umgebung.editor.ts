import { phosphorMapPin } from '@ng-icons/phosphor-icons/regular';

import type { ModuleEditor } from '../../core/modules/module-api';

export const UMGEBUNG_EDITOR: ModuleEditor = {
  key: 'umgebung',
  name: { de: 'Umgebung', en: 'Surroundings' },
  icon: phosphorMapPin,
  load: () => import('./umgebung.component').then((file) => file.UmgebungComponent),
};
