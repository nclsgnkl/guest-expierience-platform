import { describe, expect, it } from 'vitest';

import { momentIn, parseWeek, todayText, weekText, type Week } from './opening-hours';
import { SURROUNDINGS_TEXTS, type SurroundingsTexts } from './surroundings.texts';

const texts = (language: 'de' | 'en') =>
  Object.fromEntries(
    Object.entries(SURROUNDINGS_TEXTS).map(([key, value]) => [key, value[language]]),
  ) as SurroundingsTexts;
const DE = texts('de');

/** Closed on Mondays, late on Fridays and Saturdays. */
const WEEK: Week = parseWeek([
  [],
  ['11:30-14:00', '17:00-22:00'],
  ['11:30-14:00', '17:00-22:00'],
  ['11:30-14:00', '17:00-22:00'],
  ['18:00-02:00'],
  ['18:00-02:00'],
  ['10:00-24:00'],
])!;
const MONDAY = '2026-12-21';
const TUESDAY = '2026-12-22';
const SATURDAY = '2026-12-26';
const SUNDAY = '2026-12-27';

describe('parseWeek', () => {
  it('takes no week with anything it does not understand', () => {
    const closed = [[], [], [], [], [], []];
    expect(parseWeek([...closed, ['09:00-18:00']])).toHaveLength(7);
    for (const broken of [
      undefined,
      'Mo-Su 09:00-18:00',
      closed,
      [...closed, null],
      [...closed, ['9-18']],
      [...closed, ['09:00-25:00']],
      [...closed, [900]],
    ]) {
      expect(parseWeek(broken)).toBeNull();
    }
  });
});

describe('todayText', () => {
  it.each([
    [MONDAY, '12:00', 'Heute geschlossen'],
    [TUESDAY, '23:00', 'Heute 11:30–14:00, 17:00–22:00'],
    [SUNDAY, '12:00', 'Heute 10:00–24:00'],
  ])('says the times of %s at %s, open or not', (date, clock, text) => {
    expect(todayText(WEEK, { date, clock }, DE)).toBe(text);
  });

  it('names what is left of the evening before after midnight, until it is over', () => {
    expect(todayText(WEEK, { date: SATURDAY, clock: '00:30' }, DE)).toBe(
      'Heute bis 2:00, 18:00–2:00',
    );
    expect(todayText(WEEK, { date: SATURDAY, clock: '02:00' }, DE)).toBe('Heute 18:00–2:00');
  });

  it('does not say "closed" while the evening before goes on', () => {
    const fridayOnly = WEEK.map((day, i) => (i === 4 ? day : []));
    const at = (clock: string) => todayText(fridayOnly, { date: SATURDAY, clock }, texts('en'));

    expect(at('01:59')).toBe('Today until 2:00');
    expect(at('02:00')).toBe('Today closed');
  });

  it('knows places that never close', () => {
    const always = parseWeek(Array.from({ length: 7 }, () => ['00:00-24:00']))!;
    expect(todayText(always, { date: MONDAY, clock: '01:00' }, DE)).toBe('Heute rund um die Uhr');
  });
});

it('takes days in a row with the same times together', () => {
  expect(weekText(WEEK, DE)).toEqual([
    { days: 'Mo', times: 'geschlossen' },
    { days: 'Di–Do', times: '11:30–14:00, 17:00–22:00' },
    { days: 'Fr–Sa', times: '18:00–2:00' },
    { days: 'So', times: '10:00–24:00' },
  ]);
  expect(weekText(WEEK, texts('en'))[0]).toEqual({ days: 'Mon', times: 'closed' });
});

it('goes by the clock of the property, not of the device', () => {
  const time = Date.parse('2026-12-25T23:30:00Z');

  expect(momentIn('Europe/Berlin')(time)).toEqual({ date: SATURDAY, clock: '00:30' });
  expect(momentIn('America/New_York')(time)).toEqual({ date: '2026-12-25', clock: '18:30' });
});
