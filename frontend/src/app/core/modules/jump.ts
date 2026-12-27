import type { Navigation } from '@angular/router';

/**
 * What a section can be opened with, by its key: the agreement between a module
 * and whoever leads to it; `null` for a target that takes nothing. It travels
 * beside the address, never in it, and holds neither codes nor passwords.
 * `ModuleDefinition.parseParams` checks it.
 */
export interface JumpParams {
  /** The id of a topic, for the way back to it. */
  readonly info: { readonly topic: string };
  readonly wlan: null;
  readonly weather: null;
  /** The keys of stored stops. */
  readonly transit: {
    readonly stops: readonly string[];
    /** One of theirs, to filter by. */
    readonly line?: string;
  };
  /** The same stops; the rest only for the way back to where the guest was. */
  readonly surroundings: {
    readonly stops: readonly string[];
    /** Of the one stop: its way was open. */
    readonly line?: string;
  };
}

/** How a section was opened, as the browser's history keeps it. */
export interface Jump {
  /** Untrusted; `null` when opened without any. */
  readonly params: unknown;
  /** The route of the section the guest came from and can go back to; `null` without one. */
  readonly from: string | null;
  /** The stay it was made in: the history outlives the guest. */
  readonly epoch: number;
}

const KEY = 'jump';

export function jumpWith(jump: Jump): { readonly state: Record<string, Jump> } {
  return { state: { [KEY]: jump } };
}

/** Of an entry of the browser's history. */
export function jumpIn(state: unknown): Jump | null {
  return (state as Record<string, Jump | undefined> | null | undefined)?.[KEY] ?? null;
}

/** `null` when the section was opened as usual. Going back brings the jump back as well. */
export function jumpOf(navigation: Navigation | null): Jump | null {
  return jumpIn(navigation?.extras.state);
}
