import { describe, expect, it } from 'vitest';

import { days, fromLabel, instantOf, slots } from './from-time';
import { TRANSIT_TEXTS, type TransitTexts } from './transit.texts';

const TEXTS = Object.fromEntries(
  Object.entries(TRANSIT_TEXTS).map(([key, value]) => [key, value.de]),
) as TransitTexts;

const ZONE = 'Europe/Berlin';
/** 13:00 on Wednesday, 23 December, at the stop. */
const NOW = Date.parse('2026-12-23T12:00:00Z');

describe('start times', () => {
  it('counts the days at the stop, today and seven more', () => {
    // 00:30 there, still the 23rd in UTC
    const week = days(Date.parse('2026-12-23T23:30:00Z'), ZONE);

    expect(week).toHaveLength(8);
    expect([week[0], week[7]]).toEqual(['2026-12-24', '2026-12-31']);
  });

  it('offers only the half hours still to come', () => {
    const open = slots('2026-12-23', NOW, ZONE).filter((slot) => slot.open);

    expect(open[0]!.time).toBe('13:30');
    expect(open.at(-1)!.time).toBe('23:30');
    expect(slots('2026-12-24', NOW, ZONE).every((slot) => slot.open)).toBe(true);
  });

  it('leaves out the hour the clocks skip and takes the first of a repeated one', () => {
    const spring = slots('2027-03-28', NOW, ZONE).filter((slot) => !slot.open);
    expect(spring.map((slot) => slot.time)).toEqual(['02:00', '02:30']);

    expect(instantOf('2027-10-31T02:30', ZONE)).toBe(Date.parse('2027-10-31T00:30:00Z'));
    expect(instantOf('2027-10-31T03:00', ZONE)).toBe(Date.parse('2027-10-31T02:00:00Z'));
  });

  it('names today, tomorrow and any other day', () => {
    const label = (value: string) => fromLabel(value, NOW, ZONE, TEXTS);

    expect(label('2026-12-23T14:30')).toBe('Ab heute, 14:30');
    expect(label('2026-12-24T08:00')).toBe('Ab morgen, 08:00');
    expect(label('2026-12-25T08:00')).toBe('Ab Fr., 25.12., 08:00');
  });
});
