import type { LanguageCode, PropertyDto } from '@gxp/api-client';

import type { TextKey } from '../i18n/text.service';
import { PLACEHOLDERS, Placeholder, STANDBY_PLACEHOLDERS } from './placeholders';

export type GreetingField =
  'heroSubtitle' | 'headline' | 'paragraph' | 'standbyHeadline' | 'standbyMessage';

export interface GreetingText {
  readonly field: GreetingField;
  readonly label: TextKey;
  /** Where the label alone does not say which one it is. */
  readonly longLabel: TextKey;
  readonly placeholders: readonly Placeholder[];
  readonly long: boolean;
}

/** The property's own texts on the guest screen, in the order they are read. */
export const GREETING_TEXTS: readonly GreetingText[] = [
  {
    field: 'heroSubtitle',
    label: 'greeting.heroSubtitle',
    longLabel: 'greeting.heroSubtitle',
    placeholders: PLACEHOLDERS,
    long: false,
  },
  {
    field: 'headline',
    label: 'greeting.headline',
    longLabel: 'greeting.headline',
    placeholders: PLACEHOLDERS,
    long: false,
  },
  {
    field: 'paragraph',
    label: 'greeting.paragraph',
    longLabel: 'greeting.paragraph',
    placeholders: PLACEHOLDERS,
    long: true,
  },
];

export const STANDBY_TEXTS: readonly GreetingText[] = [
  {
    field: 'standbyHeadline',
    label: 'greeting.standbyHeadline',
    longLabel: 'greeting.standbyHeadlineLong',
    placeholders: STANDBY_PLACEHOLDERS,
    long: false,
  },
  {
    field: 'standbyMessage',
    label: 'greeting.standbyMessage',
    longLabel: 'greeting.standbyMessageLong',
    placeholders: STANDBY_PLACEHOLDERS,
    long: true,
  },
];

/** The texts that a language has none of. */
export function missingTexts(
  texts: Pick<PropertyDto, GreetingField>,
  language: LanguageCode,
): GreetingText[] {
  return [...GREETING_TEXTS, ...STANDBY_TEXTS].filter(
    ({ field }) => !texts[field][language]?.trim(),
  );
}
