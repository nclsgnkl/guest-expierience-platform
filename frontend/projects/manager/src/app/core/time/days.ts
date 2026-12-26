import { LOCALES, type Language } from '../i18n/language';

/**
 * Days of the calendar as `2026-12-25`, without a time or a time zone. As text they compare and
 * sort by date.
 */
export type Day = string;

const DAY_MS = 24 * 60 * 60_000;

/** `month` counts from 0. A day or month beyond its range runs on into the next. */
export function dayFrom(year: number, month: number, date: number): Day {
  return new Date(Date.UTC(year, month, date)).toISOString().slice(0, 10);
}

/** The numbers of a day; `month` counts from 0, `weekday` from Sunday. */
export function partsOf(day: Day): { year: number; month: number; date: number; weekday: number } {
  const at = new Date(day);
  return {
    year: at.getUTCFullYear(),
    month: at.getUTCMonth(),
    date: at.getUTCDate(),
    weekday: at.getUTCDay(),
  };
}

export function addDays(day: Day, count: number): Day {
  const { year, month, date } = partsOf(day);
  return dayFrom(year, month, date + count);
}

export function daysBetween(from: Day, to: Day): number {
  return (Date.parse(to) - Date.parse(from)) / DAY_MS;
}

export function mondayOf(day: Day): Day {
  return addDays(day, -((partsOf(day).weekday + 6) % 7));
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

export function formatDay(
  day: Day,
  language: Language,
  options: Intl.DateTimeFormatOptions,
): string {
  return new Intl.DateTimeFormat(LOCALES[language], { ...options, timeZone: 'UTC' }).format(
    new Date(day),
  );
}
