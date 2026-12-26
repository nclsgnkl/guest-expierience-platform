import type { UmgebungModuleContentDto } from '@gxp/api-client';
import { phosphorMapPin } from '@ng-icons/phosphor-icons/regular';

import type { ModuleEditor } from '../../core/modules/module-api';

export const UMGEBUNG_EDITOR: ModuleEditor = {
  key: 'umgebung',
  name: { de: 'Umgebung', en: 'Surroundings' },
  icon: phosphorMapPin,
  contents: {
    position: { de: 'Lage der Unterkunft', en: 'Location of the property' },
    signature: { de: 'Unterschrift', en: 'Signature' },
    adoptedPlaces: { de: 'Übernommene Orte', en: 'Adopted places' },
    ownPlaces: { de: 'Eigene Orte', en: 'Own places' },
    automaticUpdates: {
      de: 'Karte und Orte von selbst laden',
      en: 'Load the map and the places by itself',
    },
  } satisfies Record<keyof UmgebungModuleContentDto, ModuleEditor['name']>,
  load: () => import('./umgebung.component').then((file) => file.UmgebungComponent),
};
