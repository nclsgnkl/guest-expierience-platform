import type { LanguageCode, PropertyDto } from '@gxp/api-client';

import { LOCALES } from '../i18n/language';
import type { TextKey } from '../i18n/text.service';

/** What the box fills into a text for the guests; it writes it as `{key}`. */
export interface Placeholder {
  readonly key: string;
  readonly label: TextKey;
}

const PROPERTY_NAME: Placeholder = { key: 'property.name', label: 'placeholder.property' };

export const PLACEHOLDERS: readonly Placeholder[] = [
  { key: 'stay.displayName', label: 'placeholder.guest' },
  { key: 'stay.checkOut|time', label: 'placeholder.time' },
  { key: 'stay.checkOut|date', label: 'placeholder.date' },
  PROPERTY_NAME,
];
/** While nobody stays in the room there is no guest and no departure. */
export const STANDBY_PLACEHOLDERS: readonly Placeholder[] = [PROPERTY_NAME];

/** Any pair of braces counts as one, as on the box. */
const CANDIDATE = /\{([^{}]*)\}/g;

const DAY_MS = 24 * 60 * 60_000;

export function unknownPlaceholder(
  text: string,
  allowed: readonly Placeholder[],
): string | undefined {
  return [...text.matchAll(CANDIDATE)].find(
    ([, key]) => !allowed.some((placeholder) => placeholder.key === key),
  )?.[0];
}

/** The text as an invented guest would read it; undefined when it says the same for everybody. */
export function exampleOf(
  text: string,
  language: LanguageCode,
  property: PropertyDto,
): string | undefined {
  const locale =
    property.languages.find(({ code }) => code === language)?.locale ?? LOCALES[language];
  const departure = new Date(
    `${new Date(Date.now() + 2 * DAY_MS).toISOString().slice(0, 10)}T${property.defaultCheckOutTime}Z`,
  );
  const write = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(departure);
  const values: Record<string, () => string> = {
    'property.name': () => property.name,
    'stay.displayName': () => (language === 'de' ? 'Familie Beispiel' : 'Example family'),
    'stay.checkOut|time': () => write({ timeStyle: 'short' }),
    'stay.checkOut|date': () => write({ dateStyle: 'medium' }),
  };
  const example = text.replace(CANDIDATE, (candidate, key: string) =>
    values[key] ? values[key]() : candidate,
  );
  return example === text ? undefined : example;
}

/** Where to put a placeholder: never into another one, where it would break both. */
export function insertionPoint(
  text: string,
  from: number,
  to: number,
): { from: number; to: number } {
  const around = [...text.matchAll(CANDIDATE)].find(
    ({ 0: found, index }) => from === to && index < from && from < index + found.length,
  );
  const end = around && around.index + around[0].length;
  return { from: end ?? from, to: end ?? to };
}
