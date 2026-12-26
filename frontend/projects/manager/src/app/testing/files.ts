import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';

/** Every file below a directory, for specs that compare sources. */
export function filesIn(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    return entry.isDirectory() ? filesIn(path) : [path];
  });
}
