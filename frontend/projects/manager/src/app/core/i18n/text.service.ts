import { Injectable, signal } from '@angular/core';

import type { Language } from './language';
import { de } from './texts.de';
import { en } from './texts.en';

export type TextKey = keyof typeof de;
export type Texts = Record<TextKey, string>;

const TEXTS: Record<Language, Texts> = { de, en };

/** Each named in itself, so that it is found in either language. */
export const LANGUAGES: readonly { code: Language; name: string }[] = [
  { code: 'de', name: 'Deutsch' },
  { code: 'en', name: 'English' },
];

type TextValues = Record<string, string | number>;

export function filled(text: string, values: TextValues): string {
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]));
}

const STORED = 'gxp.manager.language';

function known(code: string | null): Language | undefined {
  return LANGUAGES.find((language) => language.code === code)?.code;
}

/** The language of the manager app itself, not that of the guests' texts. Kept per browser. */
@Injectable({ providedIn: 'root' })
export class TextService {
  private readonly chosen = signal<Language>(
    known(localStorage.getItem(STORED)) ??
      navigator.languages.map((tag) => known(tag.slice(0, 2))).find((code) => code) ??
      'de',
  );
  readonly language = this.chosen.asReadonly();

  /** A property, so that components can hold it on its own. Fills `{name}` with the value of that name. */
  readonly t = (key: TextKey, values: TextValues = {}): string =>
    filled(TEXTS[this.language()][key], values);

  choose(language: Language): void {
    this.chosen.set(language);
    localStorage.setItem(STORED, language);
  }
}
