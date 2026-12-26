import { inject } from '@angular/core';

import type { Language } from '../i18n/language';
import { TextService, filled } from '../i18n/text.service';

/** The texts of one module, by their key. */
export type ModuleTexts = Record<string, Readonly<Record<Language, string>>>;

/** For a field of a component; like `t` of the app, for the texts of the module. */
export function moduleTexts<T extends ModuleTexts>(texts: T) {
  const { language } = inject(TextService);
  return (key: keyof T, values: Record<string, string | number> = {}): string =>
    filled(texts[key]![language()], values);
}
