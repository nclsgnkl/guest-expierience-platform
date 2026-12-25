import type { TextKey } from '../core/i18n/text.service';

export interface NavigationEntry {
  readonly path: string;
  readonly label: TextKey;
  readonly icon: string;
}

/** Only pages that exist: an entry is added together with its page. */
export const NAVIGATION: readonly NavigationEntry[] = [
  { path: '/', label: 'nav.overview', icon: 'phosphorHouse' },
];
