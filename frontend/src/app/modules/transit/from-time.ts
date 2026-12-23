/**
 * The start time of the filter, on the stop's wall clock: a day of the coming
 * week and a full or half hour, written `yyyy-MM-ddTHH:mm` as the server reads
 * it. Days are `yyyy-MM-dd`.
 */
import type { TransitTexts } from './transit.texts';

export const DAYS_AHEAD = 7;
const STEP_MINUTES = 30;
const DAY_MS = 86_400_000;

function wallClock(time: number, timeZone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone,
    })
      .formatToParts(time)
      .map((part) => [part.type, part.value]),
  );
  return `${parts['year']}-${parts['month']}-${parts['day']}T${parts['hour']}:${parts['minute']}`;
}

/**
 * When the stop's clock shows this, or `null` when it never does, as in the hour
 * skipped in spring. Of an hour shown twice, the first time, as the server does.
 */
export function instantOf(value: string, timeZone: string): number | null {
  const asUtc = Date.parse(`${value}:00Z`);
  // the offsets in force around it
  const offsets = [asUtc - DAY_MS, asUtc + DAY_MS].map(
    (time) => Date.parse(`${wallClock(time, timeZone)}:00Z`) - time,
  );
  const matches = offsets
    .map((offset) => asUtc - offset)
    .filter((time) => wallClock(time, timeZone) === value);
  return matches.length ? Math.min(...matches) : null;
}

/** A start time that is reached says nothing more than "now". */
export function reached(value: string, now: number, timeZone: string): boolean {
  const time = instantOf(value, timeZone);
  return time === null || time <= now;
}

/** Today at the stop and the days after it. */
export function days(now: number, timeZone: string): readonly string[] {
  const today = Date.parse(wallClock(now, timeZone).slice(0, 10));
  return Array.from({ length: DAYS_AHEAD + 1 }, (_, ahead) =>
    new Date(today + ahead * DAY_MS).toISOString().slice(0, 10),
  );
}

export interface Slot {
  readonly time: string;
  readonly value: string;
  /** Still to come. */
  readonly open: boolean;
}

export function slots(day: string, now: number, timeZone: string): readonly Slot[] {
  return Array.from({ length: (24 * 60) / STEP_MINUTES }, (_, step) => {
    const time = new Date(step * STEP_MINUTES * 60_000).toISOString().slice(11, 16);
    const value = `${day}T${time}`;
    return { time, value, open: !reached(value, now, timeZone) };
  });
}

/** Weekday and date of a day, e.g. "Fr." and "25.12.". */
export function dayName(day: string, locale: string) {
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(Date.parse(day));
  return {
    weekday: format({ weekday: 'short' }),
    date: format({ day: '2-digit', month: '2-digit' }),
    /** As one, e.g. "Fr., 25.12.". */
    full: format({ weekday: 'short', day: '2-digit', month: '2-digit' }),
  };
}

/** What the filter button says of a chosen start time. */
export function fromLabel(
  value: string,
  now: number,
  timeZone: string,
  texts: TransitTexts,
): string {
  const [day, time] = value.split('T') as [string, string];
  const [today, tomorrow] = days(now, timeZone);
  const name =
    day === today
      ? texts.todayInLabel
      : day === tomorrow
        ? texts.tomorrow
        : dayName(day, texts.locale).full;
  return texts.fromAt.replace('{day}', name).replace('{time}', time);
}
