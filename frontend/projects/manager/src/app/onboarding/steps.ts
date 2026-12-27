import type { Language } from '../core/i18n/language';
import type { TextKey, TextService } from '../core/i18n/text.service';
import { ModuleEditor, editorPath } from '../core/modules/module-editor';

export type SetupGroup = 'house' | 'sections' | 'guestScreen' | 'start';

export const GROUP_TEXTS: Record<SetupGroup, TextKey> = {
  house: 'setup.house',
  sections: 'setup.sections',
  guestScreen: 'setup.guestScreen',
  start: 'setup.start',
};

export interface SetupStep {
  /** Under which the box keeps its state; one that changes is open again on every box. */
  readonly key: string;
  readonly group: SetupGroup;
  readonly path: string;
  readonly name: string;
  /** What to do on the page now. */
  readonly text: string;
  /** Whether the first guest would miss it. */
  readonly needed: boolean;
  readonly needsInternet: boolean;
}

interface PageStep {
  readonly key: string;
  readonly path: string;
  readonly name: TextKey;
  readonly text: TextKey;
  readonly needed: boolean;
}

const HOUSE: readonly PageStep[] = [
  {
    key: 'property',
    path: '/property',
    name: 'nav.property',
    text: 'setup.propertyText',
    needed: true,
  },
  { key: 'rooms', path: '/rooms', name: 'nav.roomsShort', text: 'setup.roomsText', needed: true },
  {
    key: 'greeting',
    path: '/greeting',
    name: 'nav.greeting',
    text: 'setup.greetingText',
    needed: true,
  },
];
const GUEST_SCREEN: readonly PageStep[] = [
  { key: 'menu', path: '/menu', name: 'nav.menu', text: 'setup.menuText', needed: false },
  { key: 'home', path: '/home', name: 'nav.home', text: 'setup.homeText', needed: false },
];
/** To the lists: what opens over them would hide the strip. */
const START: readonly PageStep[] = [
  { key: 'screen', path: '/rooms', name: 'setup.screen', text: 'setup.screenText', needed: true },
  { key: 'stay', path: '/stays', name: 'setup.stay', text: 'setup.stayText', needed: true },
];

/** The whole setup in its order; every section with an editor has a step. */
export function stepsOf(
  editors: readonly ModuleEditor[],
  language: Language,
  t: TextService['t'],
): SetupStep[] {
  const steps = (group: SetupGroup, pages: readonly PageStep[]) =>
    pages.map((page) => ({
      ...page,
      group,
      name: t(page.name),
      text: t(page.text),
      needsInternet: false,
    }));
  const sections = editors.map(({ key, name, setup }) => ({
    // set apart from the pages above, whatever a section is called
    key: `section-${key}`,
    group: 'sections' as const,
    path: editorPath(key),
    name: name[language],
    text: setup.text[language],
    needed: false,
    needsInternet: setup.needsInternet === true,
  }));
  return [
    ...steps('house', HOUSE),
    ...sections,
    ...steps('guestScreen', GUEST_SCREEN),
    ...steps('start', START),
  ];
}
