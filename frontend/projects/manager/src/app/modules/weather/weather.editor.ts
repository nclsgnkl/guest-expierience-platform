import { phosphorSun } from '@ng-icons/phosphor-icons/regular';

import type { ModuleEditor } from '../../core/modules/module-api';

export const WEATHER_EDITOR: ModuleEditor = {
  key: 'weather',
  name: { de: 'Wetter', en: 'Weather' },
  icon: phosphorSun,
  load: () => import('./weather.component').then((file) => file.WeatherComponent),
};
