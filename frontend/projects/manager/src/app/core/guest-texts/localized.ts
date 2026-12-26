import type { LanguageCode, PropertyDto } from '@gxp/api-client';

import { LANGUAGE_TEXTS } from '../house/start-choices';
import type { TextService } from '../i18n/text.service';
import type { Problems } from '../page/form-state';
import { Placeholder, unknownPlaceholder } from './placeholders';

export const TEXT_LANGUAGES: readonly LanguageCode[] = ['de', 'en'];

/** A text for the guests while somebody edits it; without one it is empty. */
export type LocalizedText = Record<LanguageCode, string>;

export function localized(
  texts: Partial<Record<string, string>> | null | undefined,
): LocalizedText {
  return { de: texts?.['de'] ?? '', en: texts?.['en'] ?? '' };
}

/** The guest screen shows a text as one paragraph; a language without any stays out. */
export function written(texts: LocalizedText): Record<string, string> {
  return Object.fromEntries(
    Object.entries(texts)
      .map(([language, text]) => [language, text.replace(/\s*\n\s*/g, ' ').trim()])
      .filter(([, text]) => text),
  );
}

/** What the box would refuse of a text; its fields are called `{name}.{language}`. */
export function textProblems<Name extends string>(
  name: Name,
  texts: LocalizedText,
  rules: {
    readonly mainLanguage: LanguageCode;
    readonly placeholders: readonly Placeholder[];
    readonly max?: number;
    /** It may be missing in every language. */
    readonly optional?: boolean;
  },
  t: TextService['t'],
): Problems<`${Name}.${LanguageCode}`> {
  const { mainLanguage, placeholders, max = Infinity, optional = false } = rules;
  const problems: Record<string, string> = {};
  for (const language of TEXT_LANGUAGES) {
    const placeholder = unknownPlaceholder(texts[language], placeholders);
    if (texts[language].trim().length > max) {
      problems[`${name}.${language}`] = t('guestText.tooLong', { max });
    } else if (placeholder) {
      problems[`${name}.${language}`] = t('guestText.unknownPlaceholder', { placeholder });
    }
  }
  const isWanted = !optional || TEXT_LANGUAGES.some((language) => texts[language].trim());
  if (isWanted && !texts[mainLanguage].trim()) {
    problems[`${name}.${mainLanguage}`] = t('guestText.mainMissing', {
      language: t(LANGUAGE_TEXTS[mainLanguage]),
    });
  }
  return problems as Problems<`${Name}.${LanguageCode}`>;
}

/** The languages guests can choose in which one of the texts is missing that the main language has. */
export function incompleteLanguages(
  texts: readonly LocalizedText[],
  { languages, mainLanguage }: PropertyDto,
): LanguageCode[] {
  return languages
    .map(({ code }) => code)
    .filter((code) => texts.some((text) => text[mainLanguage].trim() && !text[code].trim()));
}

/** To show a problem: the language that shows, unless only the other one has some. */
export function languageOfProblem<Field extends string>(
  fields: readonly Field[],
  problems: Problems<Field>,
  current: LanguageCode,
): LanguageCode {
  const names = fields.filter((field) => problems[field]);
  const languages = names.map((field) =>
    TEXT_LANGUAGES.find((language) => field.endsWith(`.${language}`)),
  );
  // a field without languages shows in either
  return names.length === 0 || languages.includes(current) || !languages[0]
    ? current
    : languages[0];
}
