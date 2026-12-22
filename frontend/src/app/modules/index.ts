/** Every module this build ships. The only file outside a module's folder that names it. */
import type { ModuleDefinition } from '../core/modules/module-api';
import { INFO_MODULE } from './info/info.definition';

export const MODULES: readonly ModuleDefinition[] = [INFO_MODULE];
