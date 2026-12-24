import { describe, expect, it } from 'vitest';

import {
  type Departure,
  asPlanned,
  findAgain,
  stopTime,
  targets,
  toRow,
  upcoming,
} from './departures';
import { TRANSIT_TEXTS, type TransitTexts } from './transit.texts';

const TEXTS = Object.fromEntries(
  Object.entries(TRANSIT_TEXTS).map(([key, value]) => [key, value.de]),
) as TransitTexts;

/** 13:00 on Wednesday, 23 December, at the stop (UTC+1). */
const NOW = Date.parse('2026-12-23T12:00:00Z');
const MINUTE = 60_000;
const FORMAT = stopTime('de-DE', 'Europe/Berlin');

function departure(change: Partial<Departure> & { in?: number } = {}): Departure {
  const time = NOW + (change.in ?? 5) * MINUTE;
  return {
    id: 'a',
    stop: 'ortsmitte',
    line: '19',
    mode: 'BUS',
    destination: 'Hauptbahnhof',
    destinationStation: change.destination ?? 'Hauptbahnhof',
    scheduled: time,
    expected: time,
    realtime: false,
    cancelled: false,
    endsEarly: false,
    platform: null,
    stops: [],
    ...change,
  };
}

const row = (change: Parameters<typeof departure>[0]) =>
  toRow(departure(change), NOW, FORMAT, TEXTS);

describe('toRow', () => {
  it('counts down under an hour, in whole minutes left', () => {
    expect(row({ in: 5 })).toMatchObject({ time: 'in 5 min', clock: '13:05', day: null });
    expect(row({ in: 59.9 }).time).toBe('in 59 min');
    expect(row({ in: 1.9 }).time).toBe('in 1 min');
    expect(row({ in: 0.9 }).time).toBe('jetzt');
    expect(row({ in: -0.4 }).time).toBe('jetzt');
  });

  it('gives the time at the stop from an hour on', () => {
    expect(row({ in: 60 })).toMatchObject({ time: '14:00', clock: null, day: null });
  });

  it('names another day', () => {
    expect(row({ in: 16 * 60 })).toMatchObject({ time: '05:00', day: 'morgen' });
    expect(row({ in: 40 * 60 })).toMatchObject({ time: '05:00', day: 'Freitag' });
  });

  it('counts down across midnight without naming a day', () => {
    const late = Date.parse('2026-12-23T22:50:00Z');
    const next = departure({ scheduled: late + 20 * MINUTE, expected: late + 20 * MINUTE });

    expect(toRow(next, late, FORMAT, TEXTS)).toMatchObject({ time: 'in 20 min', day: null });
  });

  it('shows the timetable time beside a changed one', () => {
    const late = row({ scheduled: NOW + 5 * MINUTE, expected: NOW + 11 * MINUTE });
    expect(late).toMatchObject({
      time: 'in 11 min',
      planned: '13:05',
      clock: '13:11',
      change: 'late',
    });

    const far = row({ scheduled: NOW + 90 * MINUTE, expected: NOW + 95 * MINUTE });
    expect(far).toMatchObject({ time: '14:35', planned: '14:30', clock: null, change: 'late' });
  });

  it('tells an early departure from a late one', () => {
    const early = row({ realtime: true, scheduled: NOW + 8 * MINUTE, expected: NOW + 5 * MINUTE });

    expect(early).toMatchObject({
      time: 'in 5 min',
      planned: '13:08',
      clock: '13:05',
      change: 'early',
      onTime: false,
    });
  });

  it('calls a trip on time only when realtime says so', () => {
    expect(row({}).onTime).toBe(false);
    expect(row({ realtime: true }).onTime).toBe(true);
    expect(row({ realtime: true, cancelled: true }).onTime).toBe(false);
    expect(
      row({ realtime: true, scheduled: NOW + 5 * MINUTE, expected: NOW + 11 * MINUTE }).onTime,
    ).toBe(false);
  });

  it('knows only the timetable and a cancellation once realtime is too old', () => {
    const call = { name: 'A', station: 'A', scheduled: NOW + 20 * MINUTE, time: NOW + 26 * MINUTE };
    const late = departure({ realtime: true, expected: NOW + 11 * MINUTE, stops: [call] });
    expect(asPlanned(late)).toMatchObject({
      expected: late.scheduled,
      realtime: false,
      stops: [{ time: call.scheduled }],
    });
    expect(asPlanned({ ...late, cancelled: true }).cancelled).toBe(true);
  });

  it('calls seconds of delay no change', () => {
    expect(row({ expected: NOW + 5 * MINUTE + 20_000 })).toMatchObject({
      planned: null,
      change: null,
    });
  });

  it('gives a bus that left early its time of day, no countdown', () => {
    const left = { realtime: true, scheduled: NOW + 3 * MINUTE };

    expect(row({ ...left, expected: NOW - 2 * MINUTE })).toMatchObject({
      gone: true,
      time: '12:58',
      planned: '13:03',
      clock: null,
      change: 'early',
      onTime: false,
    });
    expect(row({ ...left, expected: NOW - 0.4 * MINUTE })).toMatchObject({
      gone: false,
      time: 'jetzt',
    });
  });

  it('says a cancelled trip is cancelled, not when it would have left', () => {
    expect(row({ cancelled: true })).toMatchObject({
      time: 'Fällt aus',
      planned: '13:05',
      clock: null,
      cancelled: true,
    });
  });

  it('says when a running trip reaches the sought stop, and how that differs', () => {
    const stops = (scheduled: number, expected: number) => [
      {
        name: 'Arkaden',
        station: 'Arkaden',
        scheduled: NOW + scheduled * MINUTE,
        time: NOW + expected * MINUTE,
      },
    ];
    const arrival = (change: Partial<Departure>) =>
      toRow(departure(change), NOW, FORMAT, TEXTS, 'Arkaden').arrival;

    expect(arrival({ stops: stops(25, 25) })).toEqual({
      text: 'Ankunft 13:25',
      planned: null,
      change: null,
    });
    expect(arrival({ stops: stops(25, 23) })).toEqual({
      text: 'Ankunft 13:23',
      planned: '13:25',
      change: 'early',
    });
    expect(arrival({ stops: stops(25, 29) })).toMatchObject({ planned: '13:25', change: 'late' });
    expect(arrival({ stops: stops(25, 25), cancelled: true })).toBeNull();
    expect(arrival({ stops: [] })).toBeNull();
  });

  it('says that a trip ends early', () => {
    expect(row({ endsEarly: true, platform: 'B' }).meta).toBe('Bus · Steig B · endet früher');
  });

  it('names mode and platform, a "Steig" for buses and a "Gleis" on rails', () => {
    expect(row({ platform: 'B' }).meta).toBe('Bus · Steig B');
    expect(row({ mode: 'REGIONAL_RAIL', platform: '3' }).meta).toBe('Regionalzug · Gleis 3');
    expect(row({ mode: 'OTHER' }).meta).toBe('');
  });
});

describe('the direction filter', () => {
  it('offers each station under the most complete of its names, sorted', () => {
    const offered = targets([
      { station: 'n', names: ['Nordheim'], lines: null },
      { station: 'bf', names: ['Musterstadt Bahnhof', 'Bahnhof'], lines: null },
    ]);

    expect(offered.map((target) => [target.station, target.label])).toEqual([
      ['bf', 'Musterstadt Bahnhof'],
      ['n', 'Nordheim'],
    ]);
  });

  it('finds the chosen station again when a new timetable renumbers the keys', () => {
    const chosen = targets([{ station: '1', names: ['Bahnhof'], lines: null }])[0]!;
    const north = { station: '1', names: ['Nordheim'], lines: null };

    expect(
      findAgain(targets([north, { station: '2', names: ['Bahnhof'], lines: null }]), chosen),
    ).toBe('2');
    expect(findAgain(targets([north]), chosen)).toBeNull();
  });
});
