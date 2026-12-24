import {
  HOUR_MS,
  heaviest,
  highest,
  isNightHour,
  localTime,
  startOfHour,
  type Condition,
  type Forecast,
} from './forecast';

const COLUMNS = 12;
const COLUMN_HOURS = 2;
/** A smaller range of temperatures is drawn as if it were this one. */
const LEAST_RANGE = 4;

/** Two hours: on the days the clocks change, one of them has one or three. */
export interface Column {
  /** When its first hour begins, which its temperature and its night are of. */
  readonly time: number;
  readonly temperature: number | null;
  /** Where the number belongs, from 0 at the top of the curve to 100. */
  readonly top: number;
  readonly condition: Condition | null;
  readonly precipitation: number | null;
  readonly night: boolean;
}

export interface Course {
  readonly columns: readonly Column[];
  /** The temperatures as an SVG path in a square of 100, open where they are not known. */
  readonly curve: string;
  /** Where the points of the curve are from left to right: only the same ones can move. */
  readonly places: string;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

/** The next 24 hours, or all of the day at the property given as `2026-12-24`. */
export function course(forecast: Forecast, now: number, date: string | null): Course {
  const hours = new Map(forecast.hours?.map((hour) => [hour.time, hour]));
  const groups = date === null ? nextHours(now) : hoursOf(date, forecast.timeZone);

  const places = groups.flatMap((times, column) =>
    times.map((time, i) => ({
      column,
      first: i === 0,
      x: ((column + 0.5 + i / times.length) / COLUMNS) * 100,
      temperature: hours.get(time)?.temperature ?? null,
    })),
  );
  // the curve ends below the last number
  const drawn = places.filter(({ column, first }) => first || column < COLUMNS - 1);
  const known = drawn.map(({ temperature }) => temperature).filter((value) => value !== null);
  const lowest = Math.min(...known);
  const range = Math.max(Math.max(...known) - lowest, LEAST_RANGE);
  const points = drawn.map(({ x, temperature }) =>
    temperature === null ? null : { x, y: 100 - ((temperature - lowest) / range) * 100 },
  );

  return {
    curve: curve(points),
    places: points.map((point) => point?.x).join(),
    columns: groups.map((times, column) => {
      const known = times.map((time) => hours.get(time));
      return {
        time: times[0]!,
        temperature: known[0]?.temperature ?? null,
        top: top(
          points,
          drawn.findIndex((place) => place.first && place.column === column),
        ),
        condition: heaviest(known.map((hour) => hour?.condition ?? null)),
        precipitation: highest(known.map((hour) => hour?.precipitation ?? null)),
        night: isNightHour(forecast, times[0]!),
      };
    }),
  };
}

function nextHours(now: number): readonly (readonly number[])[] {
  const start = startOfHour(now);
  return Array.from({ length: COLUMNS }, (_, column) =>
    Array.from(
      { length: COLUMN_HOURS },
      (_, hour) => start + (column * COLUMN_HOURS + hour) * HOUR_MS,
    ),
  );
}

/** By the clock on the wall, so that a day of 23 or 25 hours has the same columns. */
function hoursOf(date: string, timeZone: string): readonly (readonly number[])[] {
  const local = localTime(timeZone);
  const groups = new Map<number, number[]>();
  // no zone is further from UTC than 14 hours, no day longer than 25
  for (let ahead = -14; ahead < 14 + 25; ahead++) {
    const time = Date.parse(date) + ahead * HOUR_MS;
    if (local.date(time) === date) {
      const column = Math.floor(local.hour(time) / COLUMN_HOURS);
      groups.set(column, [...(groups.get(column) ?? []), time]);
    }
  }
  return [...groups.values()];
}

/** Above the highest part of the curve below the number, so that it touches no slope. */
function top(points: readonly (Point | null)[], at: number): number {
  const point = points[at];
  if (!point) {
    // beside the open end of the curve
    const near = [...points.slice(0, at)].reverse().find((one) => one !== null);
    return (near ?? points.slice(at).find((one) => one !== null))?.y ?? 50;
  }
  const beside = [points[at - 1], points[at + 1]].filter((one) => !!one);
  return Math.min(point.y, ...beside.map(({ y }) => 0.1 * point.y + 0.9 * y));
}

/** Smooth through every point, without going beyond any of them. */
function curve(points: readonly (Point | null)[]): string {
  const slopes = points.map((_, i) => slope(points[i - 1], points[i], points[i + 1]));
  return points
    .map((point, i) => {
      if (!point) {
        return '';
      }
      const before = points[i - 1];
      if (!before) {
        // the line back to itself shows a single known hour as a dot
        return `M${at(point.x, point.y)}${points[i + 1] ? '' : 'h0'}`;
      }
      const third = (point.x - before.x) / 3;
      return `C${[
        at(before.x + third, before.y + slopes[i - 1]! * third),
        at(point.x - third, point.y - slopes[i]! * third),
        at(point.x, point.y),
      ].join(' ')}`;
    })
    .join('');
}

const at = (x: number, y: number) => `${round(x)},${round(y)}`;
const round = (value: number) => Math.round(value * 100) / 100;

/** The harmonic mean of the slopes on both sides, level where they turn. */
function slope(
  before: Point | null | undefined,
  point: Point | null | undefined,
  after: Point | null | undefined,
): number {
  if (!point) {
    return 0;
  }
  const rise = (from: Point, to: Point) => (to.y - from.y) / (to.x - from.x);
  const one = before ? rise(before, point) : after ? rise(point, after) : 0;
  const other = after ? rise(point, after) : one;
  return one * other <= 0 ? 0 : (2 * one * other) / (one + other);
}
