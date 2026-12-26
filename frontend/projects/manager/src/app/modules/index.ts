/** Every editor of this app, in the order of the navigation. The only file outside a module's folder that names it. */
import type { ModuleEditor } from '../core/modules/module-api';
import { INFO_EDITOR } from './info/info.editor';
import { TRANSIT_EDITOR } from './transit/transit.editor';
import { UMGEBUNG_EDITOR } from './umgebung/umgebung.editor';
import { WEATHER_EDITOR } from './weather/weather.editor';
import { WLAN_EDITOR } from './wlan/wlan.editor';

export const MODULE_EDITORS: readonly ModuleEditor[] = [
  WLAN_EDITOR,
  INFO_EDITOR,
  TRANSIT_EDITOR,
  WEATHER_EDITOR,
  UMGEBUNG_EDITOR,
];
