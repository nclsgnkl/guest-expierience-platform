import { Injectable, signal } from '@angular/core';

/**
 * For a module that draws by itself, outside CSS: tells it to read its tokens again.
 * They are up to date in `afterRenderEffect`, because `App` sets this together with
 * `<html data-theme>`.
 */
@Injectable({ providedIn: 'root' })
export class ModuleTheme {
  readonly current = signal<'light' | 'dark'>('light');
}
