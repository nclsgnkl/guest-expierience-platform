import { InjectionToken, type Type } from '@angular/core';

import type { Localized } from '../content/property.model';

export type { Localized };

/**
 * What a section module gives the app. Everything a module may use from the
 * app comes through this folder; the app knows a module only through this
 * interface and never by name.
 */
export interface ModuleDefinition<
  TAuthored extends object = object,
  TResolved extends object = object,
> {
  /** The menu entry the module fills (the catalogue key). */
  readonly key: string;
  /**
   * The untrusted guest view → the content with every language, or `null` when
   * it cannot be shown. Never throws and never logs.
   */
  parse(view: unknown, defaultLanguage: string): TAuthored | null;
  /** The content in one language; `text` picks it. */
  resolve(content: TAuthored, text: (value: Localized<string>) => string): TResolved;
  /** Renders the resolved content, which it receives as its `content` input. */
  readonly component: Type<unknown>;
}

/** The modules this build ships, provided by the application config. */
export const GUEST_MODULES = new InjectionToken<readonly ModuleDefinition[]>('GUEST_MODULES');

/**
 * A language map from the wire, or `null` unless it is a plain object of
 * strings with a non-blank entry for the property's default language (the one
 * every other language falls back to). No length bound: the authoring limits
 * apply to templates, and resolved text can outgrow them.
 */
export function localizedOrNull(value: unknown, defaultLanguage: string): Localized<string> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const map = value as Record<string, unknown>;
  if (Object.values(map).some((entry) => typeof entry !== 'string')) {
    return null;
  }
  const fallback = map[defaultLanguage] as string | undefined;
  if (fallback === undefined || fallback.trim() === '') {
    return null;
  }
  return { ...map } as Localized<string>;
}
