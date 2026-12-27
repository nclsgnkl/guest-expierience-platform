import { InfoModuleRowDto, InfoModuleTopicDto } from '@gxp/api-client';

import {
  LanguageCode,
  LocalizedText,
  PLACEHOLDERS,
  Problems,
  PropertyDto,
  TEXT_LANGUAGES,
  TextService,
  incompleteLanguages,
  localized,
  textProblems,
  written,
} from '../../core/modules/module-api';

export type RowStyle = InfoModuleRowDto.StyleEnum;
export type Link = InfoModuleTopicDto.LinksEnum;

export interface Row {
  label: LocalizedText;
  value: LocalizedText;
  style: RowStyle;
}

/** A topic while somebody edits it. */
export interface Topic {
  id: string;
  title: LocalizedText;
  lede: LocalizedText;
  rows: Row[];
  links: Link[];
}

/** As the box has them. */
export const MAX_TOPICS = 20;
export const MAX_ROWS = 10;
export const MAX_LINKS = 3;
export const MAX_TITLE = 40;
export const MAX_TEXT = 240;

export const PARTS = ['label', 'value'] as const;
export type Part = (typeof PARTS)[number];

export type TopicField =
  `title.${LanguageCode}` | `lede.${LanguageCode}` | `rows.${number}.${Part}.${LanguageCode}`;

export const EMPTY_ROW: Row = { label: localized(null), value: localized(null), style: 'TEXT' };

/** Not `randomUUID`: that is missing where the box is reached over plain HTTP. */
export function newTopic(): Topic {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return {
    id: [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join(''),
    title: localized(null),
    lede: localized(null),
    rows: [],
    links: [],
  };
}

export function topicOf({ id, title, lede, rows, links }: InfoModuleTopicDto): Topic {
  return {
    id,
    title: localized(title),
    lede: localized(lede),
    rows: rows.map(({ label, value, style }) => ({
      label: localized(label),
      value: localized(value),
      style,
    })),
    links: [...links],
  };
}

export function contentOfTopic({ id, title, lede, rows, links }: Topic): InfoModuleTopicDto {
  return {
    id,
    title: written(title),
    lede: written(lede),
    rows: rows.map(({ label, value, style }) => ({
      label: written(label),
      value: written(value),
      style,
    })),
    links,
  };
}

/** A row without any text is left out. */
export function hasText({ label, value }: Row): boolean {
  return [label, value].some((texts) => TEXT_LANGUAGES.some((language) => texts[language].trim()));
}

export function incompleteTopics(topics: readonly Topic[], property: PropertyDto): LanguageCode[] {
  return incompleteLanguages(
    topics.flatMap(({ title, lede, rows }) => [
      title,
      lede,
      ...rows.flatMap(({ label, value }) => [label, value]),
    ]),
    property,
  );
}

/**
 * What the box would refuse.
 *
 * @param placeOf under which number the fields of a row stand
 */
export function topicProblems(
  { title, lede, rows }: Topic,
  { mainLanguage }: PropertyDto,
  needsContent: string,
  appText: TextService['t'],
  placeOf: (index: number) => number = (index) => index,
): Problems<TopicField> {
  const rules = { mainLanguage, placeholders: PLACEHOLDERS, max: MAX_TEXT };
  const hasLede = TEXT_LANGUAGES.some((language) => lede[language].trim());
  return {
    ...textProblems('title', title, { ...rules, max: MAX_TITLE }, appText),
    ...textProblems('lede', lede, { ...rules, optional: true }, appText),
    ...(!hasLede && rows.length === 0 && { [`lede.${mainLanguage}`]: needsContent }),
    ...Object.assign(
      {},
      ...rows.flatMap((row, index) =>
        PARTS.map((part) =>
          textProblems(`rows.${placeOf(index)}.${part}`, row[part], rules, appText),
        ),
      ),
    ),
  };
}
