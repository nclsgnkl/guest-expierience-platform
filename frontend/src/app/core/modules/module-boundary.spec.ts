import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Modules come and go without the app depending on them: the app imports only
 * the list (`modules/index.ts`), and a module imports only its own folder, the
 * module API (`core/modules/`) and libraries — never the generated wire models.
 */
const SRC = resolve(process.cwd(), 'src', 'app');
const MODULES = `${resolve(SRC, 'modules')}/`;
const MODULE_API = `${resolve(SRC, 'core', 'modules')}/`;

function sources(directory: string, endings = ['.ts']): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      return sources(path, endings);
    }
    return endings.some((ending) => path.endsWith(ending)) && !path.endsWith('.spec.ts')
      ? [path]
      : [];
  });
}

/** Every import or re-export specifier, static or dynamic. */
function specifiers(source: string): string[] {
  return [...source.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g)].map(
    (match) => match[1]!,
  );
}

function violations(file: string, source: string): string[] {
  const inModule = file.startsWith(MODULES) && file.slice(MODULES.length).includes('/');
  return specifiers(source).filter((specifier) => {
    if (specifier.startsWith('@gxp/')) {
      return inModule;
    }
    if (!specifier.startsWith('.')) {
      return false;
    }
    const target = resolve(file, '..', specifier);
    if (inModule) {
      const ownFolder = `${MODULES}${file.slice(MODULES.length).split('/')[0]}/`;
      return !target.startsWith(ownFolder) && !target.startsWith(MODULE_API);
    }
    if (file.startsWith(MODULES)) {
      return false; // the list itself names the modules
    }
    const namesAModule = `${target}/`.startsWith(MODULES);
    return namesAModule && !(file === resolve(SRC, 'app.config.ts') && `${target}/` === MODULES);
  });
}

describe('module boundary', () => {
  it('holds in every source file', () => {
    const files = sources(SRC);
    expect(files.filter((file) => file.startsWith(MODULES)).length).toBeGreaterThan(1);

    const offenders = files.flatMap((file) =>
      violations(file, readFileSync(file, 'utf8')).map(
        (specifier) => `${file.slice(SRC.length + 1)} imports ${specifier}`,
      ),
    );

    expect(offenders).toEqual([]);
  });

  it('catches each forbidden direction', () => {
    const inCore = resolve(SRC, 'core', 'guest', 'x.ts');
    const inModule = `${MODULES}info/x.ts`;

    expect(
      violations(inCore, "import { A } from '../../modules/info/info.definition';"),
    ).toHaveLength(1);
    expect(violations(inCore, "import { MODULES } from '../../modules';")).toHaveLength(1);
    expect(violations(inModule, "import { B } from '../wlan/wlan.definition';")).toHaveLength(1);
    expect(
      violations(inModule, "import { C } from '../../core/content/property-content.service';"),
    ).toHaveLength(1);
    expect(violations(inModule, "import type { D } from '@gxp/api-client';")).toHaveLength(1);
    expect(violations(inModule, "import { E } from '../../core/modules/module-api';")).toEqual([]);
  });
});

/** The guest app stays free of the manager app and of its component library. */
describe('manager boundary', () => {
  const ROOT = resolve(process.cwd(), 'src');
  const MANAGER = `${resolve(process.cwd(), 'projects')}/`;

  function managerImports(file: string, source: string): string[] {
    return specifiers(source).filter(
      (specifier) =>
        specifier.startsWith('@angular/material') ||
        (specifier.startsWith('.') && resolve(file, '..', specifier).startsWith(MANAGER)),
    );
  }

  it('holds in every source file and style sheet', () => {
    const offenders = sources(ROOT, ['.ts', '.css']).flatMap((file) =>
      managerImports(file, readFileSync(file, 'utf8')).map(
        (specifier) => `${file.slice(ROOT.length + 1)} imports ${specifier}`,
      ),
    );

    expect(offenders).toEqual([]);
  });

  it('catches each forbidden import', () => {
    const file = resolve(ROOT, 'app', 'x.ts');

    for (const line of [
      "import { MatMenuModule } from '@angular/material/menu';",
      "import { App } from '../../projects/manager/src/app/app.component';",
      "@import '@angular/material/prebuilt-themes/azure-blue.css';",
    ]) {
      expect(managerImports(file, line)).toHaveLength(1);
    }
    expect(managerImports(file, "import { CdkMenu } from '@angular/cdk/menu';")).toEqual([]);
  });
});
