import type { TextKey } from '../core/i18n/text.service';

export interface NavigationEntry {
  readonly path: string;
  readonly label: TextKey;
  readonly icon: string;
  /** Set where a group of entries begins; not shown on the phone. */
  readonly group?: TextKey;
}

/** Only pages that exist: an entry is added together with its page. */
export const NAVIGATION: readonly NavigationEntry[] = [
  { path: '/', label: 'nav.overview', icon: 'phosphorHouse' },
  { path: '/stays', label: 'nav.stays', icon: 'phosphorCalendarBlank' },
  {
    path: '/property',
    label: 'nav.property',
    icon: 'phosphorHouseLine',
    group: 'nav.administration',
  },
];
