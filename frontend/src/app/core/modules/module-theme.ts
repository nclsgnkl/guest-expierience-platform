import { Injectable, inject } from '@angular/core';

import { PreferencesService } from '../preferences/preferences.service';

/**
 * For a module that draws by itself, outside CSS: tells it to read its tokens again.
 * They are up to date in `afterRenderEffect`.
 */
@Injectable({ providedIn: 'root' })
export class ModuleTheme {
  readonly current = inject(PreferencesService).resolvedTheme;
}
