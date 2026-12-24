import { InjectionToken, type Type } from '@angular/core';

import type { Localized } from '../content/property.model';
import type { REGISTERED_ICONS } from '../icons/registered-icons';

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
  /**
   * Only for data that changes by itself: the app fetches it while the section
   * is shown and hands the component a `live` input (`LiveState`) and a
   * `narrow` input (`LiveNarrow`) to ask for part of it.
   */
  readonly live?: LiveSource;
  /**
   * What the section was opened with by a jump (`JumpParams`), untrusted → what
   * the component receives as its `params` input, or `null` to open as usual.
   */
  parseParams?(params: unknown): object | null;
  /** The section stays open without a touch, instead of giving way to Home. */
  readonly staysOpen?: boolean;
  /** What the module offers for Home's widget column, by the key the server names it with. */
  readonly widgets?: Readonly<Record<string, WidgetDefinition>>;
}

/**
 * The inside of a widget; the app draws its frame. It gets the module's resolved
 * content as `content` and, with live data of its own, `live` (`LiveState`). A
 * list in it that scrolls carries `appWidgetList`.
 */
export interface WidgetDefinition {
  readonly component: Type<unknown>;
  /** Of the whole widget, in rem; the column cuts it to its own. */
  readonly height: number;
  /** The frame draws it before the title. */
  readonly icon?: keyof typeof REGISTERED_ICONS;
  readonly live?: LiveSource;
  /** What the jump into the section hands over (`JumpParams`), from the data shown. */
  jumpParams?(data: unknown): object | null;
}

export interface LiveSource<TData = unknown> {
  /** The untrusted answer → what the screen reads, or `null`. Never throws and never logs. */
  parse(data: unknown): TData | null;
  /** True while the server is still getting the data: it is asked again shortly, until it is not. */
  pending?(data: TData): boolean;
  /**
   * Whether the screen can be used with this: until the first such answer the app
   * shows "loading" or "not available" in its place. Without it: not `pending`.
   */
  ready?(data: TData): boolean;
}

export interface LiveState<TData = unknown> {
  /** The last readable answer. */
  readonly data: TData | null;
  /**
   * When `data` arrived, by this device's clock (epoch ms). Without `data`: set
   * once the server said there is nothing to show.
   */
  readonly receivedAt: number | null;
  /** The last request did not bring a readable answer. */
  readonly failed: boolean;
  /** The server is still getting the data: what `data` lacks may still come. */
  readonly pending?: boolean;
  /** What `data` was asked with, when narrowed. */
  readonly query?: LiveQuery;
  /**
   * Only in a widget and without `data`: what the guest has just set in it, by
   * the field's name, while the data for it is on its way.
   */
  readonly chosen?: Readonly<Record<string, readonly string[]>>;
  /** The box cannot be reached: `data` is the last answer, and choices may be `locked`. */
  readonly offline?: boolean;
}

/** What a module narrows its live data to; names and values are the module's own. */
export type LiveQuery = Readonly<Record<string, string>>;

/** Asks for the live data narrowed like this from now on; `{}` for all of it. */
export type LiveNarrow = (query: LiveQuery) => void;

export function sameQuery(one: LiveQuery = {}, other: LiveQuery = {}): boolean {
  const names = Object.keys(one);
  return (
    names.length === Object.keys(other).length && names.every((name) => one[name] === other[name])
  );
}

/**
 * Whether a choice that leads to `query` needs the box while it cannot be
 * reached: only the basic view (`{}`) is kept on the kiosk. Its control is then
 * `disabled`; `global.css` has the look (*Locked controls*).
 */
export function locked(live: LiveState, query: LiveQuery): boolean {
  return live.offline === true && !sameQuery(query);
}

/** No answer yet. */
export const LIVE_WAITING: LiveState<never> = { data: null, receivedAt: null, failed: false };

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
