/** Every editor of this app, in the order of the navigation. The only file outside a module's folder that names it. */
import type { ModuleEditor } from '../core/modules/module-api';
import { INFO_EDITOR } from './info/info.editor';
import { TRANSIT_EDITOR } from './transit/transit.editor';
import { SURROUNDINGS_EDITOR } from './surroundings/surroundings.editor';
import { WEATHER_EDITOR } from './weather/weather.editor';
import { WLAN_EDITOR } from './wlan/wlan.editor';

export const MODULE_EDITORS: readonly ModuleEditor[] = [
  WLAN_EDITOR,
  INFO_EDITOR,
  TRANSIT_EDITOR,
  WEATHER_EDITOR,
  SURROUNDINGS_EDITOR,
];
