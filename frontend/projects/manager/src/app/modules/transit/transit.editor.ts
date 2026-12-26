import { phosphorTrain } from '@ng-icons/phosphor-icons/regular';

import type { ModuleEditor } from '../../core/modules/module-api';

export const TRANSIT_EDITOR: ModuleEditor = {
  key: 'transit',
  name: { de: 'Abfahrten', en: 'Departures' },
  icon: phosphorTrain,
  load: () => import('./transit.component').then((file) => file.TransitComponent),
};
