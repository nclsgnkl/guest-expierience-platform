import type { SurroundingsModuleContentDto } from '@gxp/api-client';
import { phosphorMapPin } from '@ng-icons/phosphor-icons/regular';

import type { ModuleEditor } from '../../core/modules/module-api';

export const SURROUNDINGS_EDITOR: ModuleEditor = {
  key: 'surroundings',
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
  } satisfies Record<keyof SurroundingsModuleContentDto, ModuleEditor['name']>,
  setup: {
    text: {
      de: 'Lege die Lage fest und wähle deine Lieblingsorte.',
      en: 'Set the position and choose your favourite places.',
    },
    needsInternet: true,
  },
  load: () => import('./surroundings.component').then((file) => file.SurroundingsComponent),
};
