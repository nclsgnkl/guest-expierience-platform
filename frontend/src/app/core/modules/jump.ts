import type { Navigation, NavigationBehaviorOptions } from '@angular/router';

/**
 * What a section can be opened with, by its key: the agreement between a module
 * and whoever leads to it; `null` for a target that takes nothing. It travels
 * beside the address, never in it, and holds neither codes nor passwords.
 * `ModuleDefinition.parseParams` checks it.
 */
export interface JumpParams {
  readonly transit: { readonly stop: string };
}

/** How a section was opened, as the browser's history keeps it. */
export interface Jump {
  /** Untrusted; `null` when opened without any. */
  readonly params: unknown;
  /** The guest came from another section and can go back to it. */
  readonly back: boolean;
  /** The stay it was made in: the history outlives the guest. */
  readonly epoch: number;
}

const KEY = 'jump';

export function jumpWith(jump: Jump): NavigationBehaviorOptions {
  return { state: { [KEY]: jump } };
}

/** `null` when the section was opened as usual. Going back brings the jump back as well. */
export function jumpOf(navigation: Navigation | null): Jump | null {
  return (navigation?.extras.state?.[KEY] as Jump | undefined) ?? null;
}
