import type { WeatherModuleContentDto } from '@gxp/api-client';
import { phosphorSun } from '@ng-icons/phosphor-icons/regular';

import type { ModuleEditor } from '../../core/modules/module-api';

export const WEATHER_EDITOR: ModuleEditor = {
  key: 'weather',
  name: { de: 'Wetter', en: 'Weather' },
  icon: phosphorSun,
  contents: {
    station: { de: 'Wetterstation', en: 'Weather station' },
    place: { de: 'Ort auf dem Bildschirm', en: 'Place on the screen' },
  } satisfies Record<keyof WeatherModuleContentDto, ModuleEditor['name']>,
  setup: {
    text: {
      de: 'Wähle die Wetterstation in deiner Nähe.',
      en: 'Choose the weather station near you.',
    },
    needsInternet: true,
  },
  load: () => import('./weather.component').then((file) => file.WeatherComponent),
};
