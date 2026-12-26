import { StayDto } from '@gxp/api-client';
import { describe, expect, it } from 'vitest';

import { HouseTime } from '../core/time/house-time';
import { barsOf, dayInNext, periodAround, stayListOf } from './stays.model';

const TIME = new HouseTime('Europe/Berlin', 'de');
/** 25 December, 11:30 in Berlin. */
const NOW = new Date('2026-12-25T10:30:00Z');
const ROOMS = [{ id: 1, code: '1', displayName: 'Dachstudio' }];

let nextId = 1;
function stay(checkIn: string, checkOut: string, more: Partial<StayDto> = {}): StayDto {
  const id = nextId++;
  return { id, roomId: 1, displayName: `Gast ${id}`, checkIn, checkOut, status: 'BOOKED', ...more };
}

describe('stayListOf', () => {
  const states = (stays: StayDto[]) => {
    const { current, past } = stayListOf(ROOMS, stays, NOW, TIME);
    return { current: current.map((entry) => entry.state), past: past.map((entry) => entry.state) };
  };

  it('puts what happens today first and what is over apart', () => {
    expect(
      states([
        stay('2026-12-28T14:00:00Z', '2026-12-30T10:00:00Z'),
        stay('2026-12-20T14:00:00Z', '2026-12-25T10:00:00Z'),
        stay('2026-12-22T14:00:00Z', '2026-12-27T10:00:00Z'),
        stay('2026-12-25T14:00:00Z', '2026-12-26T10:00:00Z'),
        stay('2026-12-22T14:00:00Z', '2026-12-25T11:00:00Z'),
        stay('2026-12-29T14:00:00Z', '2026-12-31T10:00:00Z', { status: 'CANCELLED' }),
        stay('2026-12-01T14:00:00Z', '9999-12-31T00:00:00Z'),
      ]),
    ).toEqual({
      current: ['leavesToday', 'comesToday', 'here', 'here', 'planned'],
      past: ['cancelled', 'past'],
    });
  });
});

describe('periodAround', () => {
  it('begins two weeks with their Monday and a month with its first day', () => {
    expect(periodAround('2026-12-27', 'weeks')).toEqual({ start: '2026-12-21', days: 14 });
    expect(periodAround('2026-12-28', 'weeks')).toEqual({ start: '2026-12-28', days: 14 });
    expect(periodAround('2028-02-29', 'month')).toEqual({ start: '2028-02-01', days: 29 });
  });

  it('leads to the periods beside it', () => {
    const weeks = periodAround('2026-12-25', 'weeks');
    expect(periodAround(dayInNext(weeks, 1, 'weeks'), 'weeks').start).toBe('2027-01-04');
    expect(periodAround(dayInNext(weeks, -1, 'weeks'), 'weeks').start).toBe('2026-12-07');

    const december = periodAround('2026-12-25', 'month');
    expect(periodAround(dayInNext(december, 1, 'month'), 'month').start).toBe('2027-01-01');
    expect(periodAround(dayInNext(december, -1, 'month'), 'month').start).toBe('2026-11-01');
  });
});

describe('barsOf', () => {
  const bars = (stays: StayDto[], start: string) => {
    const { current, past } = stayListOf(ROOMS, stays, NOW, TIME);
    return barsOf(1, [...current, ...past], { start, days: 14 }, TIME).map(({ left, width }) => ({
      from: Math.round(left * 14) / 100,
      to: Math.round((left + width) * 14) / 100,
    }));
  };

  it('places a stay by the clock at the property, also around a change of the clocks', () => {
    // noon to 18:00 across the night in which summer time begins
    expect(bars([stay('2026-03-28T11:00:00Z', '2026-03-29T16:00:00Z')], '2026-03-23')).toEqual([
      { from: 5.5, to: 6.75 },
    ]);
  });

  it('cuts off what lies outside, and never ends without a departure', () => {
    expect(
      bars(
        [
          stay('2026-12-01T14:00:00Z', '2026-12-21T11:00:00Z'),
          stay('2026-12-22T11:00:00Z', '9999-12-31T00:00:00Z'),
        ],
        '2026-12-21',
      ),
    ).toEqual([
      { from: 0, to: 0.5 },
      { from: 1.5, to: 14 },
    ]);
  });

  it('leaves out cancelled stays, other rooms and other times', () => {
    expect(
      bars(
        [
          stay('2026-12-22T11:00:00Z', '2026-12-24T11:00:00Z', { status: 'CANCELLED' }),
          stay('2026-12-22T11:00:00Z', '2026-12-24T11:00:00Z', { roomId: 2 }),
          stay('2027-01-04T11:00:00Z', '2027-01-06T11:00:00Z'),
        ],
        '2026-12-21',
      ),
    ).toEqual([]);
  });
});
