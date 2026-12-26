import {
  phosphorCalendarBlank,
  phosphorClockCounterClockwise,
  phosphorHouse,
  phosphorHouseLine,
  phosphorLayout,
  phosphorList,
  phosphorMonitor,
  phosphorTextT,
} from '@ng-icons/phosphor-icons/regular';

import type { Language } from '../core/i18n/language';
import type { TextKey, TextService } from '../core/i18n/text.service';
import { ModuleEditor, editorPath } from '../core/modules/module-editor';

interface Page {
  readonly path: string;
  readonly label: TextKey;
  /** For the bar on the phone, where the label is too long for it. */
  readonly short?: TextKey;
  /** The drawing itself, like that of a module. */
  readonly icon: string;
}

export interface NavigationEntry {
  readonly path: string;
  readonly label: string;
  readonly short: string;
  readonly icon: string;
  /** Set where a group of entries begins; not shown on the phone. */
  readonly group?: string;
}

/** Only pages that exist: an entry is added together with its page. */
const EVERY_DAY: readonly Page[] = [
  { path: '/', label: 'nav.overview', icon: phosphorHouse },
  { path: '/stays', label: 'nav.stays', icon: phosphorCalendarBlank },
  { path: '/rooms', label: 'nav.rooms', short: 'nav.roomsShort', icon: phosphorMonitor },
];
const GUEST_SCREEN: readonly Page[] = [
  { path: '/home', label: 'nav.home', icon: phosphorLayout },
  { path: '/menu', label: 'nav.menu', icon: phosphorList },
  { path: '/greeting', label: 'nav.greeting', icon: phosphorTextT },
];
const ADMINISTRATION: readonly Page[] = [
  { path: '/property', label: 'nav.property', icon: phosphorHouseLine },
  { path: '/log', label: 'nav.log', icon: phosphorClockCounterClockwise },
];

/** The phone has the first ones in its bar and the others under "Mehr". */
export const IN_BOTTOM_BAR = EVERY_DAY.length;

/** The sections stand where their editors are, in the order of these. */
export function navigationOf(
  editors: readonly ModuleEditor[],
  language: Language,
  t: TextService['t'],
): NavigationEntry[] {
  const entries = (pages: readonly Page[]) =>
    pages.map(({ path, label, short, icon }) => ({
      path,
      label: t(label),
      short: t(short ?? label),
      icon,
    }));
  const sections = editors.map(({ key, name, icon }) => ({
    path: editorPath(key),
    label: name[language],
    short: name[language],
    icon,
  }));
  return [
    ...entries(EVERY_DAY),
    ...grouped(t('nav.guestScreen'), entries(GUEST_SCREEN)),
    ...grouped(t('nav.sections'), sections),
    ...grouped(t('nav.administration'), entries(ADMINISTRATION)),
  ];
}

function grouped(group: string, entries: readonly NavigationEntry[]): NavigationEntry[] {
  return entries.map((entry, index) => (index === 0 ? { ...entry, group } : entry));
}

/** The one that a page belongs to; pages of a room belong to the rooms. */
export function entryOf(
  url: string,
  entries: readonly NavigationEntry[],
): NavigationEntry | undefined {
  const [path] = url.split(/[?#]/);
  return entries.find((entry) => path === entry.path || path!.startsWith(`${entry.path}/`));
}
