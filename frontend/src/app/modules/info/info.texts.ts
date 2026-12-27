import type { Localized } from '../../core/modules/module-api';

/** The module's own UI texts. */
export const INFO_TEXTS = {
  related: { de: 'Passt dazu', en: 'Related' },
} satisfies Record<string, Localized<string>>;

export type InfoTexts = Record<keyof typeof INFO_TEXTS, string>;
