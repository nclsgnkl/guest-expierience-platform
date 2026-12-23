import { describe, expect, it } from 'vitest';

import {
  type Departure,
  destinations,
  findAgain,
  stopTime,
  toRow,
  towards,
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
    expect(toRow(departure({ realtime: true }), NOW, FORMAT, TEXTS, null, true).onTime).toBe(false);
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

describe('the board', () => {
  it('drops departures that have left, by the expected time', () => {
    const list = [
      departure({ id: 'gone', in: -1 }),
      departure({ id: 'just', in: -0.4 }),
      departure({ id: 'late', scheduled: NOW - 10 * MINUTE, expected: NOW + MINUTE }),
    ];

    expect(upcoming(list, NOW).map((d) => d.id)).toEqual(['just', 'late']);
  });

  it('keeps an early departure until its planned time, then drops it', () => {
    const early = departure({ scheduled: NOW + 3 * MINUTE, expected: NOW - MINUTE });

    expect(upcoming([early], NOW)).toEqual([early]);
    expect(upcoming([early], NOW + 3.4 * MINUTE)).toEqual([early]);
    expect(upcoming([early], NOW + 4 * MINUTE)).toEqual([]);
  });

  const calls = (...names: string[]) =>
    names.map((name) => ({ name, station: name, scheduled: NOW, time: NOW }));
  const VIA = 'Goethestraße via Hbf';
  const TRIPS = [
    departure({ id: 'sign', destination: VIA, stops: calls('Hbf', 'Goethestraße') }),
    departure({ id: 'passing', destination: 'Nordheim', stops: calls('Goethestraße', 'Nordheim') }),
    departure({ id: 'ends-hbf', destination: 'Hbf', stops: calls('Arkaden', 'Hbf') }),
    departure({ id: 'blind', destination: 'Hbf' }),
    departure({ id: 'elsewhere', destination: 'Südwest', stops: calls('Südwest') }),
    departure({ id: 'unsigned', destination: '' }),
  ];

  it('offers every destination once, in a stable order', () => {
    expect(destinations(TRIPS).map((target) => target.label)).toEqual([
      VIA,
      'Hbf',
      'Nordheim',
      'Südwest',
    ]);
  });

  it('includes trips that only call at the chosen destination', () => {
    expect(towards(TRIPS, 'Hbf').map((d) => d.id)).toEqual(['sign', 'ends-hbf', 'blind']);
  });

  it('lists no trip that only calls at the last stop of another destination', () => {
    expect(towards(TRIPS, VIA).map((d) => d.id)).toEqual(['sign']);
  });

  const ending = (destination: string, destinationStation: string) =>
    departure({ destination, destinationStation });

  it('offers a station once, under the most complete of its names', () => {
    const trips = [ending('Bahnhof', 'bf'), ending('Musterstadt Bahnhof', 'bf')];

    expect(destinations(trips)).toMatchObject([{ station: 'bf', label: 'Musterstadt Bahnhof' }]);
  });

  it('keeps stations apart that only share a name', () => {
    const trips = [ending('Markt', 'here'), ending('Markt', 'there')];

    expect(destinations(trips).map((target) => target.station)).toEqual(['here', 'there']);
    expect(towards(trips, 'there')).toEqual([trips[1]]);
  });

  it('matches by station where the names differ', () => {
    const passing = departure({
      destination: 'Nordheim',
      stops: [{ name: 'Bahnhof', station: 'bf', scheduled: NOW, time: NOW }],
    });

    expect(towards([passing], 'bf')).toEqual([passing]);
    expect(towards([passing], 'Bahnhof')).toEqual([]);
  });

  it('finds the chosen station again when a new timetable renumbers the keys', () => {
    const chosen = destinations([ending('Bahnhof', '1')])[0]!;
    const renumbered = destinations([ending('Nordheim', '1'), ending('Bahnhof', '2')]);

    expect(findAgain(renumbered, chosen)).toBe('2');
    expect(findAgain(destinations([ending('Nordheim', '1')]), chosen)).toBeNull();
  });
});
