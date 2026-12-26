import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Editors come and go without the app depending on them: only the list (`modules/index.ts`) names
 * them, and only the routes and the configuration read it. An editor uses its own folder, the
 * module API, its own part of the generated client and libraries.
 */
const APP = resolve(process.cwd(), 'projects', 'manager', 'src', 'app');
const MODULES = `${resolve(APP, 'modules')}/`;
const MODULE_API = resolve(APP, 'core', 'modules', 'module-api');
const READ_THE_LIST = ['app.routes.ts', 'app.config.ts', 'testing/box.ts'].map((file) =>
  resolve(APP, file),
);
const IMPORT = /(?:\bimport\b|\bexport\b)([^'";]*?)(?:\bfrom\s*)?\(?\s*['"]([^'"]+)['"]/g;

function violations(file: string, source: string): string[] {
  const key = file.startsWith(MODULES) && /^([^/]+)\//.exec(file.slice(MODULES.length))?.[1];
  return [...source.matchAll(IMPORT)]
    .filter(([, names, from]) => !isAllowed(file, key || undefined, names!, from!))
    .map(([, , from]) => from!);
}

function isAllowed(file: string, key: string | undefined, names: string, from: string): boolean {
  const target = from.startsWith('.') ? resolve(file, '..', from) : undefined;
  if (key) {
    return target
      ? target === MODULE_API || target.startsWith(`${MODULES}${key}/`)
      : from !== '@gxp/api-client' || areOwn(names, key);
  }
  const isList = file === `${MODULES}index.ts`;
  return (
    isList ||
    !`${target}/`.startsWith(MODULES) ||
    (`${target}/` === MODULES && READ_THE_LIST.includes(file))
  );
}

/** The client names everything of a module after it. */
function areOwn(names: string, key: string): boolean {
  const own = new RegExp(`^(ManagerModule)?${key[0]!.toUpperCase()}${key.slice(1)}[A-Z]`);
  return names
    .replace(/\btype\b|[{}]/g, '')
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name)
    .every((name) => own.test(name));
}

function sources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      return sources(path);
    }
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
  });
}

describe('module boundary of the manager app', () => {
  it('holds in every source file', () => {
    const files = sources(APP);
    expect(files.filter((file) => file.startsWith(MODULES)).length).toBeGreaterThan(1);

    const offenders = files.flatMap((file) =>
      violations(file, readFileSync(file, 'utf8')).map(
        (from) => `${file.slice(APP.length + 1)} imports ${from}`,
      ),
    );
    expect(offenders).toEqual([]);
  });

  it('catches each forbidden direction', () => {
    const inCore = resolve(APP, 'core', 'page', 'x.ts');
    const inModule = `${MODULES}info/x.ts`;

    for (const [file, line] of [
      [inCore, "import { INFO_EDITOR } from '../../modules/info/info.editor';"],
      [inCore, "import { MODULE_EDITORS } from '../../modules';"],
      [inCore, "const x = () => import('../../modules/info/info.component');"],
      [inModule, "import { A } from '../wlan/wlan.editor';"],
      [inModule, "import { MODULE_EDITORS } from '../index';"],
      [inModule, "import { HouseStore } from '../../core/house/house.store';"],
      [inModule, "import { ModuleEdit } from '../../core/modules/module-edit';"],
      [inModule, "import type { PropertyDto } from '@gxp/api-client';"],
      [inModule, "import { InfoModuleRowDto, ManagerModuleWlanService } from '@gxp/api-client';"],
    ] as const) {
      expect(violations(file, line), line).toHaveLength(1);
    }
    for (const line of [
      "import { ModuleEdit } from '../../core/modules/module-api';",
      "import { InfoModuleRowDto, ManagerModuleInfoService } from '@gxp/api-client';",
      "import { INFO_TEXTS } from './info.texts';",
      "import { Component } from '@angular/core';",
    ]) {
      expect(violations(inModule, line), line).toEqual([]);
    }
  });
});
