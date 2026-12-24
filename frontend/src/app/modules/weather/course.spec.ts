import { describe, expect, it } from 'vitest';

import { course } from './course';
import { HOUR_MS, type Forecast, type Hour } from './forecast';

/** 14:20 on 24 December at the property. */
const NOW = Date.parse('2026-12-24T13:20:00Z');
const MIDNIGHT = Date.parse('2026-12-23T23:00:00Z');

function forecast(
  change: (index: number) => Partial<Hour> = () => ({}),
  midnight = MIDNIGHT,
): Forecast {
  return {
    serverTime: NOW,
    loading: false,
    timeZone: 'Europe/Berlin',
    issuedAt: NOW,
    hours: Array.from({ length: 72 }, (_, i) => ({
      time: midnight + i * HOUR_MS,
      temperature: i,
      condition: 'cloudy',
      precipitation: 5,
      wind: 10,
      gust: 20,
      ...change(i),
    })),
    sun: [],
  };
}

/** The curve's points, one list for each unbroken stretch. */
const stretches = (curve: string) =>
  curve
    .split('M')
    .slice(1)
    .map((stretch) =>
      stretch
        .replace('h0', '')
        .split('C')
        .map((part) => part.split(' ').at(-1)!.split(',').map(Number)),
    );

const clocks = (times: readonly { time: number }[]) =>
  times.map(({ time }) =>
    new Date(time).toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', timeStyle: 'short' }),
  );

describe('course', () => {
  it('goes from the running hour through the next 24, in steps of two hours', () => {
    const { columns, curve } = course(forecast(), NOW, null);

    expect(columns).toHaveLength(12);
    expect(clocks(columns).slice(0, 6)).toEqual([
      '14:00',
      '16:00',
      '18:00',
      '20:00',
      '22:00',
      '00:00',
    ]);
    expect(columns.map(({ temperature }) => temperature)).toEqual(
      Array.from({ length: 12 }, (_, i) => 14 + 2 * i),
    );
    // every hour up to the last number
    expect(stretches(curve)).toHaveLength(1);
    expect(stretches(curve)[0]).toHaveLength(23);
  });

  it('takes the heavier weather and the higher risk of two hours', () => {
    const changes: Record<number, Partial<Hour>> = {
      15: { condition: 'rain', precipitation: 70 },
      16: { condition: null, precipitation: null },
      18: { condition: null, precipitation: null },
      19: { condition: null, precipitation: null },
    };
    const { columns } = course(
      forecast((i) => changes[i] ?? {}),
      NOW,
      null,
    );

    expect(columns.slice(0, 3).map((one) => [one.condition, one.precipitation])).toEqual([
      ['rain', 70],
      ['cloudy', 5],
      [null, null],
    ]);
  });

  it('leaves a gap in the curve where the temperature is not known', () => {
    const unknown = [18, 19, 21];
    const { columns, curve } = course(
      forecast((i) => (unknown.includes(i) ? { temperature: null } : {})),
      NOW,
      null,
    );

    // 14 to 17, 20 alone, 22 to 12
    expect(stretches(curve).map((stretch) => stretch.length)).toEqual([4, 1, 15]);
    expect(columns[2]!.temperature).toBeNull();
    expect(curve).not.toContain('NaN');
    expect(columns.every(({ top }) => top >= 0 && top <= 100)).toBe(true);
  });

  it('has its points at the same places, unless there is a gap or the clocks change', () => {
    const full = course(forecast(), NOW, null).places;
    const spring = forecast(() => ({}), Date.parse('2027-03-27T23:00:00Z'));

    expect(course(forecast(), NOW, '2026-12-25').places).toBe(full);
    expect(course(spring, NOW, '2027-03-29').places).toBe(full);
    expect(course(spring, NOW, '2027-03-28').places).not.toBe(full);

    // as many points known, but not the same
    const without = (hour: number) =>
      course(
        forecast((i) => (i === hour ? { temperature: null } : {})),
        NOW,
        '2026-12-25',
      ).places;
    expect(without(24)).not.toBe(full);
    expect(without(24)).not.toBe(without(46));
  });

  it('draws nothing when no temperature is known', () => {
    const { columns, curve } = course(
      forecast(() => ({ temperature: null })),
      NOW,
      null,
    );

    expect(curve).toBe('');
    expect(columns.every(({ top }) => top >= 0 && top <= 100)).toBe(true);
  });

  it('fills the height, but does not make mountains of a few tenths', () => {
    const heights = (temperature: (i: number) => number) =>
      stretches(
        course(
          forecast((i) => ({ temperature: temperature(i) })),
          NOW,
          null,
        ).curve,
      )[0]!.map(([, y]) => y!);

    const wide = heights((i) => i);
    expect([Math.min(...wide), Math.max(...wide)]).toEqual([0, 100]);
    const narrow = heights((i) => 5 + (i % 2));
    expect([Math.min(...narrow), Math.max(...narrow)]).toEqual([75, 100]);
  });

  it('puts a number above the curve on a slope too', () => {
    const [first, second] = course(forecast(), NOW, null).columns;
    const [points] = stretches(course(forecast(), NOW, null).curve);

    // rising: the curve is higher just after the hour
    expect(second!.top).toBeLessThan(points![2]![1]!);
    expect(first!.top).toBeLessThan(points![0]![1]!);
  });

  it('shows a whole day, and the end of the forecast as unknown', () => {
    const { columns } = course(forecast(), NOW, '2026-12-26');
    expect(clocks(columns)[0]).toBe('00:00');
    expect(clocks(columns).at(-1)).toBe('22:00');
    expect(columns[0]!.temperature).toBe(48);

    const beyond = course(forecast(), NOW, '2026-12-27');
    expect(beyond.columns).toHaveLength(12);
    expect(beyond.columns.every(({ condition }) => condition === null)).toBe(true);
    expect(beyond.curve).toBe('');
  });

  it.each([
    ['23', '2027-03-28', '2027-03-27T23:00:00Z', ['00:00', '03:00', '04:00'], [0, 2, 3]],
    ['25', '2027-10-31', '2027-10-30T22:00:00Z', ['00:00', '02:00', '04:00'], [0, 2, 5]],
  ])('keeps its twelve columns on a day of %s hours', (length, date, midnight, first, hours) => {
    const { columns, curve } = course(
      forecast(() => ({}), Date.parse(midnight)),
      NOW,
      date,
    );

    expect(columns).toHaveLength(12);
    expect(clocks(columns).slice(0, 3)).toEqual(first);
    expect(clocks(columns).at(-1)).toBe('22:00');
    expect(columns.slice(0, 3).map(({ temperature }) => temperature)).toEqual(hours);
    const places = stretches(curve)[0]!.map(([x]) => x!);
    expect(places).toHaveLength(Number(length) - 1);
    expect([...places].sort((a, b) => a - b)).toEqual(places);
  });
});
