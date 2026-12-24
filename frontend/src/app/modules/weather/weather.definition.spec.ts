import { describe, expect, it } from 'vitest';

import { WEATHER_LIVE, WEATHER_MODULE } from './weather.definition';

const HOUR = {
  time: '2026-12-24T13:00:00Z',
  temperature: 7.35,
  condition: 'heavy-rain',
  precipitation: 61,
  wind: 6.12,
  gust: 12.96,
};
const ANSWER = {
  serverTime: '2026-12-24T13:20:00Z',
  loading: false,
  timeZone: 'Europe/Berlin',
  issuedAt: '2026-12-24T09:00:00Z',
  hours: [{ time: '2026-12-24T12:00:00Z' }, HOUR],
  sun: [{ date: '2026-12-24', sunrise: '2026-12-24T07:03:00Z', sunset: '2026-12-24T15:15:00Z' }],
};
const NOTHING = { ...ANSWER, issuedAt: null, hours: null, sun: null };

describe('WEATHER_MODULE', () => {
  it('takes the place and nothing without one', () => {
    expect(WEATHER_MODULE.parse({ place: 'Pentling' }, 'de')).toEqual({ place: 'Pentling' });
    for (const broken of [null, {}, { place: ' ' }, { place: 7 }, 'Pentling']) {
      expect(WEATHER_MODULE.parse(broken, 'de')).toBeNull();
    }
  });

  it('resolves its texts in the chosen language', () => {
    const { place, texts } = WEATHER_MODULE.resolve({ place: 'Pentling' }, (text) => text['en']!);

    expect(place).toBe('Pentling');
    expect(texts.staysDry).toBe('Staying dry');
  });
});

describe('WEATHER_LIVE', () => {
  it('reads an answer, its times as epoch milliseconds and what is missing as unknown', () => {
    const forecast = WEATHER_LIVE.parse(ANSWER)!;

    expect(forecast.issuedAt).toBe(Date.parse(ANSWER.issuedAt));
    expect(forecast.hours).toEqual([
      {
        time: Date.parse('2026-12-24T12:00:00Z'),
        temperature: null,
        condition: null,
        precipitation: null,
        wind: null,
        gust: null,
      },
      { ...HOUR, time: Date.parse(HOUR.time) },
    ]);
    expect(forecast.sun).toEqual([
      {
        date: '2026-12-24',
        sunrise: Date.parse('2026-12-24T07:03:00Z'),
        sunset: Date.parse('2026-12-24T15:15:00Z'),
      },
    ]);
  });

  it('keeps an hour whose condition it does not know', () => {
    const forecast = WEATHER_LIVE.parse({ ...ANSWER, hours: [{ ...HOUR, condition: 'hail' }] })!;

    expect(forecast.hours![0]).toMatchObject({ condition: null, temperature: 7.35 });
  });

  it('waits without hours only while the box loads', () => {
    for (const loading of [true, false]) {
      const forecast = WEATHER_LIVE.parse({ ...NOTHING, loading })!;
      expect(WEATHER_LIVE.pending!(forecast)).toBe(loading);
      expect(WEATHER_LIVE.ready!(forecast)).toBe(false);
    }
    expect(WEATHER_LIVE.pending!(WEATHER_LIVE.parse(ANSWER)!)).toBe(false);
  });

  it.each([
    ['the running hour', [HOUR], true],
    ['only hours that have passed', [{ ...HOUR, time: '2026-12-24T12:00:00Z' }], false],
    ['nothing known from now on', [{ time: HOUR.time }], false],
    ['no hour', [], false],
  ])('says whether it can be used with %s', (_, hours, usable) => {
    expect(WEATHER_LIVE.ready!(WEATHER_LIVE.parse({ ...ANSWER, hours })!)).toBe(usable);
  });

  it.each([
    ['nothing', null],
    ['text', 'rain'],
    ['no server time', { ...ANSWER, serverTime: undefined }],
    ['no time zone', { ...ANSWER, timeZone: undefined }],
    ['an unknown time zone', { ...ANSWER, timeZone: 'Mars/Olympus' }],
    ['hours of an unknown age', { ...ANSWER, issuedAt: null }],
    ['hours that are no list', { ...ANSWER, hours: {} }],
    ['an hour without a time', { ...ANSWER, hours: [{ ...HOUR, time: 'soon' }] }],
    ['a temperature as text', { ...ANSWER, hours: [{ ...HOUR, temperature: '7' }] }],
    ['a broken hour', { ...ANSWER, hours: [null] }],
    ['hours without the sun', { ...ANSWER, sun: null }],
    ['an unreadable sunrise', { ...ANSWER, sun: [{ ...ANSWER.sun[0], sunrise: 'early' }] }],
  ])('rejects %s', (_, broken) => {
    expect(WEATHER_LIVE.parse(broken)).toBeNull();
  });
});
