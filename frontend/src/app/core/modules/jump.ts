import type { Navigation, NavigationBehaviorOptions } from '@angular/router';

/**
 * What a section can be opened with, by its key: the agreement between a module
 * and whoever leads to it. It travels beside the address, never in it, and holds
 * neither codes nor passwords. `ModuleDefinition.parseParams` checks it.
 */
export interface JumpParams {
  readonly transit: { readonly stop: string };
}

const KEY = 'params';

export function jumpWith(params: object | null): NavigationBehaviorOptions {
  return params === null ? {} : { state: { [KEY]: params } };
}

/** Untrusted; `undefined` when the section was opened without any. */
export function paramsOf(navigation: Navigation | null): unknown {
  return navigation?.extras.state?.[KEY];
}
