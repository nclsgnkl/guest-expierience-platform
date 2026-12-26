/** Every module this build ships. The only file outside a module's folder that names it. */
import type { ModuleDefinition } from '../core/modules/module-api';
import { INFO_MODULE } from './info/info.definition';
import { TRANSIT_MODULE } from './transit/transit.definition';
import { SURROUNDINGS_MODULE } from './surroundings/surroundings.definition';
import { WEATHER_MODULE } from './weather/weather.definition';
import { WLAN_MODULE } from './wlan/wlan.definition';

export const MODULES: readonly ModuleDefinition[] = [
  INFO_MODULE,
  TRANSIT_MODULE,
  SURROUNDINGS_MODULE,
  WEATHER_MODULE,
  WLAN_MODULE,
];
