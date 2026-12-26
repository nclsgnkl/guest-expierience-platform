import type { TextKey } from '../core/i18n/text.service';

export interface NavigationEntry {
  readonly path: string;
  readonly label: TextKey;
  /** For the bar on the phone, where the label is too long for it. */
  readonly short?: TextKey;
  readonly icon: string;
  /** Set where a group of entries begins; not shown on the phone. */
  readonly group?: TextKey;
}

/**
 * Only pages that exist: an entry is added together with its page. The phone has the first
 * `IN_BOTTOM_BAR` in its bar and the others under "Mehr".
 */
export const NAVIGATION: readonly NavigationEntry[] = [
  { path: '/', label: 'nav.overview', icon: 'phosphorHouse' },
  { path: '/stays', label: 'nav.stays', icon: 'phosphorCalendarBlank' },
  { path: '/rooms', label: 'nav.rooms', short: 'nav.roomsShort', icon: 'phosphorMonitor' },
  { path: '/home', label: 'nav.home', icon: 'phosphorLayout', group: 'nav.guestScreen' },
  { path: '/menu', label: 'nav.menu', icon: 'phosphorList' },
  { path: '/greeting', label: 'nav.greeting', icon: 'phosphorTextT' },
  {
    path: '/property',
    label: 'nav.property',
    icon: 'phosphorHouseLine',
    group: 'nav.administration',
  },
];

export const IN_BOTTOM_BAR = 3;
