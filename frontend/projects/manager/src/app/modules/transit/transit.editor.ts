import type { TransitModuleContentDto } from '@gxp/api-client';
import { phosphorTrain } from '@ng-icons/phosphor-icons/regular';

import type { ModuleEditor } from '../../core/modules/module-api';

export const TRANSIT_EDITOR: ModuleEditor = {
  key: 'transit',
  name: { de: 'Abfahrten', en: 'Departures' },
  icon: phosphorTrain,
  contents: {
    region: { de: 'Ort', en: 'Town' },
    stops: { de: 'Haltestellen', en: 'Stops' },
  } satisfies Record<keyof TransitModuleContentDto, ModuleEditor['name']>,
  load: () => import('./transit.component').then((file) => file.TransitComponent),
};
