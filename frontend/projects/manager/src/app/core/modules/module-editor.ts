import { InjectionToken, Type } from '@angular/core';

import type { Language } from '../i18n/language';

/** The page of a section, for what guests find in it. */
export interface ModuleEditor {
  /** The section in the catalogue of the box. */
  readonly key: string;
  /** What this app calls it; guests read the name in their menu. */
  readonly name: Readonly<Record<Language, string>>;
  /** The drawing itself, an icon of `@ng-icons`. */
  readonly icon: string;
  /** What the log calls each property of the content: `… satisfies Record<keyof …ModuleContentDto, …>`. */
  readonly contents: Readonly<Record<string, Readonly<Record<Language, string>>>>;
  /** Its step in the initial setup: what to do on its page now. */
  readonly setup: {
    readonly text: Readonly<Record<Language, string>>;
    readonly needsInternet?: true;
  };
  readonly load: () => Promise<Type<unknown>>;
}

/** In the order of the navigation. A section without one has no entry there. */
export const EDITORS = new InjectionToken<readonly ModuleEditor[]>('EDITORS');

export function editorPath(key: string): string {
  return `/sections/${key}`;
}

/** The way to the page of a section, for a note of `app-arrange-list`; none without an editor. */
export function editorLinks(
  editors: readonly ModuleEditor[],
  key: string,
  text: string,
): { text: string; path: string }[] {
  return editors
    .filter((editor) => editor.key === key)
    .map(() => ({ text, path: editorPath(key) }));
}
