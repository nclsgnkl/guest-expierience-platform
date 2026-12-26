import type { AppearanceMode, LanguageCode, PropertyDto } from '@gxp/api-client';

import type { TextKey, TextService } from '../i18n/text.service';

/** What a screen starts with, set for the property, a room or a stay. */
export interface StartValues {
  readonly language: LanguageCode;
  readonly appearance: AppearanceMode;
}

export const LANGUAGE_TEXTS: Record<LanguageCode, TextKey> = {
  de: 'language.de',
  en: 'language.en',
};
export const APPEARANCE_TEXTS: Record<AppearanceMode, TextKey> = {
  light: 'appearance.light',
  dark: 'appearance.dark',
  system: 'appearance.system',
};

/**
 * The two selects for it. Their empty value takes over what the next level up has.
 *
 * @param likeText names that level, with `{value}` for what it has
 */
export function startChoices(
  property: PropertyDto,
  above: StartValues,
  likeText: TextKey,
  t: TextService['t'],
) {
  const like = (text: TextKey) => ({ value: '', text: t(likeText, { value: t(text) }) });
  return [
    {
      name: 'language' as const,
      label: 'start.language' as const,
      options: [
        like(LANGUAGE_TEXTS[above.language]),
        ...property.languages.map(({ code }) => ({ value: code, text: t(LANGUAGE_TEXTS[code]) })),
      ],
    },
    {
      name: 'appearance' as const,
      label: 'start.appearance' as const,
      options: [
        like(APPEARANCE_TEXTS[above.appearance]),
        ...property.appearances.map(({ mode }) => ({
          value: mode,
          text: t(APPEARANCE_TEXTS[mode]),
        })),
      ],
    },
  ];
}

/** The box passes over what is not offered any more, and would refuse to save it: then empty. */
export function offeredStart(
  property: PropertyDto,
  start: Partial<StartValues>,
): { language: string; appearance: string } {
  return {
    language: property.languages.find(({ code }) => code === start.language)?.code ?? '',
    appearance: property.appearances.find(({ mode }) => mode === start.appearance)?.mode ?? '',
  };
}
