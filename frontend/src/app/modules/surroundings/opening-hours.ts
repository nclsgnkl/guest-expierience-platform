import { fill, type SurroundingsTexts } from './surroundings.texts';

/** From and to, as `09:00`; an end not after the beginning is on the next day. */
export interface TimeRange {
  readonly from: string;
  readonly to: string;
}

/** Monday to Sunday; an empty day is closed. */
export type Week = readonly (readonly TimeRange[])[];

const DAYS = 7;
const RANGE = /^((?:[01]\d|2[0-3]):[0-5]\d)-((?:[01]\d|2[0-3]):[0-5]\d|24:00)$/;

/** `null` for what is not understood: half a week would be wrong. */
export function parseWeek(value: unknown): Week | null {
  if (!Array.isArray(value) || value.length !== DAYS) {
    return null;
  }
  const week = value.map((day: unknown) =>
    Array.isArray(day)
      ? day.map((range: unknown) => {
          const ends = typeof range === 'string' ? RANGE.exec(range) : null;
          return ends && { from: ends[1]!, to: ends[2]! };
        })
      : [null],
  );
  return week.flat().includes(null) ? null : (week as TimeRange[][]);
}

/** A point in time at the property. */
export interface Moment {
  /** As `2026-12-24`. */
  readonly date: string;
  /** As `09:00`. */
  readonly clock: string;
}

/** Without a known zone the device's own has to do. */
export function momentIn(timeZone: string | null): (time: number) => Moment {
  const format = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: timeZone ?? undefined,
  });
  return (time) => {
    const parts = Object.fromEntries(
      format.formatToParts(time).map(({ type, value }) => [type, value]),
    );
    return {
      date: `${parts['year']}-${parts['month']}-${parts['day']}`,
      clock: `${parts['hour']}:${parts['minute']}`,
    };
  };
}

/** 0 is Monday. */
function weekday(date: string): number {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % DAYS;
}

function timeText(time: string): string {
  return time.replace(/^0/, '');
}

function rangeText({ from, to }: TimeRange, texts: SurroundingsTexts): string {
  const allDay = from === '00:00' && (to === '24:00' || to === from);
  return allDay ? texts.allDay : `${timeText(from)}–${timeText(to)}`;
}

function dayText(ranges: readonly TimeRange[], texts: SurroundingsTexts): string {
  return ranges.map((range) => rangeText(range, texts)).join(', ') || texts.closed;
}

/**
 * The times of today, never whether it is open now. After midnight what is left
 * of the evening before comes first.
 */
export function todayText(week: Week, { date, clock }: Moment, texts: SurroundingsTexts): string {
  const today = weekday(date);
  const left = week[(today + DAYS - 1) % DAYS]!.filter(({ from, to }) => to < from && to > clock);
  const parts = [
    ...left.map(({ to }) => fill(texts.until, { time: timeText(to) })),
    ...(left.length > 0 && week[today]!.length === 0 ? [] : [dayText(week[today]!, texts)]),
  ];
  return fill(texts.today, { hours: parts.join(', ') });
}

/** The week, days in a row with the same times together. */
export function weekText(week: Week, texts: SurroundingsTexts): { days: string; times: string }[] {
  const format = new Intl.DateTimeFormat(texts.locale, { weekday: 'short', timeZone: 'UTC' });
  // 5 January 1970 was a Monday
  const name = (day: number) => format.format(Date.UTC(1970, 0, 5 + day));
  const groups: { first: number; last: number; times: string }[] = [];
  week.forEach((ranges, day) => {
    const times = dayText(ranges, texts);
    const group = groups.at(-1);
    if (group?.times === times) {
      group.last = day;
    } else {
      groups.push({ first: day, last: day, times });
    }
  });
  return groups.map(({ first, last, times }) => ({
    days: first === last ? name(first) : `${name(first)}–${name(last)}`,
    times,
  }));
}
