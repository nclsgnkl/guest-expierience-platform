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
});
