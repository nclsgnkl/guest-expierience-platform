import { describe, expect, it } from 'vitest';

import { HouseTime } from './house-time';

const NOW = new Date('2026-12-25T23:30:00Z');

describe('HouseTime', () => {
  it('writes the time at the property, not that of the browser', () => {
    // one browser, two places: at most one of them can be its own
    const berlin = new HouseTime('Europe/Berlin', 'de');
    const auckland = new HouseTime('Pacific/Auckland', 'de');

    expect([berlin.time(NOW), auckland.time(NOW)]).toEqual(['00:30', '12:30']);
    expect(berlin.longDate(NOW)).toBe('Samstag, 26. Dezember');
    expect(new HouseTime('America/New_York', 'de').longDate(NOW)).toBe('Freitag, 25. Dezember');
  });

  it('follows summer time', () => {
    const berlin = new HouseTime('Europe/Berlin', 'de');

    expect(berlin.time(new Date('2026-03-29T00:59:00Z'))).toBe('01:59');
    expect(berlin.time(new Date('2026-03-29T01:00:00Z'))).toBe('03:00');
  });

  it('writes dates in the language of the app and adds the year when it is far away', () => {
    const de = new HouseTime('Europe/Berlin', 'de');
    const en = new HouseTime('Europe/Berlin', 'en');
    const sunday = new Date('2026-12-27T10:00:00Z');

    expect(de.date(sunday, NOW)).toBe('So, 27.12.');
    expect(en.date(sunday, NOW)).toBe('Sun, 27 Dec');
    expect(de.date(new Date('2027-08-01T10:00:00Z'), NOW)).toBe('So, 01.08.2027');
  });

  it('reads a time as that of the property, not that of the browser', () => {
    const at = (zone: string) => new HouseTime(zone, 'de').at('2026-12-27', '15:00').toISOString();

    expect(at('Europe/Berlin')).toBe('2026-12-27T14:00:00.000Z');
    expect(at('Pacific/Auckland')).toBe('2026-12-27T02:00:00.000Z');
    expect(at('America/New_York')).toBe('2026-12-27T20:00:00.000Z');
  });

  it('knows on which side of the change of the clocks a time lies', () => {
    const berlin = new HouseTime('Europe/Berlin', 'de');
    const at = (day: string, clock: string) => berlin.at(day, clock).toISOString();

    // arrival before the night of the change, departure after it
    expect(at('2026-03-28', '15:00')).toBe('2026-03-28T14:00:00.000Z');
    expect(at('2026-03-29', '11:00')).toBe('2026-03-29T09:00:00.000Z');
    expect(at('2026-10-24', '15:00')).toBe('2026-10-24T13:00:00.000Z');
    expect(at('2026-10-25', '11:00')).toBe('2026-10-25T10:00:00.000Z');
    // 02:30 is skipped in spring and comes twice in autumn
    expect(at('2026-03-29', '02:30')).toBe('2026-03-29T01:30:00.000Z');
    expect(at('2026-10-25', '02:30')).toBe('2026-10-25T00:30:00.000Z');
    // west of Greenwich the change comes hours later by UTC
    const newYork = new HouseTime('America/New_York', 'de');
    expect(newYork.at('2026-03-08', '01:59').toISOString()).toBe('2026-03-08T06:59:00.000Z');
    expect(newYork.at('2026-03-08', '03:00').toISOString()).toBe('2026-03-08T07:00:00.000Z');
  });
});
