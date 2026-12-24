import { describe, expect, it } from 'vitest';

import {
  CONDITIONS,
  HOUR_MS,
  age,
  boxTime,
  conditionName,
  currentHour,
  days,
  degrees,
  hint,
  hintText,
  isNight,
  localTime,
  nextSunEvent,
  steps,
  timeInText,
  type Condition,
  type Forecast,
  type Hour,
} from './forecast';
import { WEATHER_TEXTS, type WeatherTexts } from './weather.texts';

const texts = (language: 'de' | 'en') =>
  Object.fromEntries(
    Object.entries(WEATHER_TEXTS).map(([key, value]) => [key, value[language]]),
  ) as WeatherTexts;
const DE = texts('de');
const EN = texts('en');
const BERLIN = 'Europe/Berlin';

type Change = Partial<Omit<Hour, 'time'>>;

/** Hours from midnight on `date`, clear and 10° unless `change` says otherwise. */
function forecast(
  change: (index: number) => Change = () => ({}),
  {
    midnight = '2026-12-23T23:00:00Z',
    length = 9 * 24,
    timeZone = BERLIN,
    sun = [] as Forecast['sun'],
  } = {},
): Forecast {
  const start = Date.parse(midnight);
  return {
    serverTime: start,
    loading: false,
    timeZone,
    issuedAt: start,
    hours: Array.from({ length }, (_, index) => ({
      time: start + index * HOUR_MS,
      temperature: 10,
      condition: 'clear',
      precipitation: 0,
      wind: 5,
      gust: 9,
      ...change(index),
    })),
    sun,
  };
}

/** On 24 December in Berlin, whose midnight the forecast above begins with. */
const at = (hour: number, minute = 0) =>
  Date.parse('2026-12-23T23:00:00Z') + hour * HOUR_MS + minute * 60_000;

const weather = (spells: Readonly<Record<number, Condition | null>>) =>
  forecast((index) => (index in spells ? { condition: spells[index]! } : {}));

/** The same from one hour up to another. */
const spell = (from: number, to: number, condition: Condition | null) =>
  Object.fromEntries(Array.from({ length: to - from }, (_, i) => [from + i, condition]));

describe('the time', () => {
  it("is the box's, carried on by this device's clock", () => {
    const answer = { ...forecast(), serverTime: at(14) };

    expect(boxTime(answer, 5_000, 5_000 + 2 * HOUR_MS)).toBe(at(16));
  });

  it('moves the running hour on without a new answer', () => {
    const run = forecast((index) => ({ temperature: index }));

    expect(currentHour(run, at(14))!.temperature).toBe(14);
    expect(currentHour(run, at(14, 59))!.temperature).toBe(14);
    expect(currentHour(run, at(38))!.temperature).toBe(38);
    expect(currentHour(run, at(9 * 24))).toBeNull();
  });

  it('lets a forecast grow old after 12 hours and expire after 48', () => {
    const run = forecast();

    expect(age(run, at(12))).toBe('fresh');
    expect(age(run, at(12) + 1)).toBe('old');
    expect(age(run, at(48))).toBe('old');
    expect(age(run, at(48) + 1)).toBe('expired');
    // by a clock that went wrong
    expect(age(run, at(-49))).toBe('expired');
    expect(age({ ...run, issuedAt: null, hours: null }, at(1))).toBe('expired');
  });
});

describe('hint', () => {
  const said = (spells: Parameters<typeof weather>[0], hour = 13, language = DE) => {
    const found = hint(weather(spells), at(hour, 20));
    return found && hintText(found, BERLIN, language);
  };

  it('names what comes and when it begins', () => {
    expect(said(spell(16, 21, 'rain'))).toBe('Regen ab 16 Uhr');
    expect(said(spell(16, 21, 'heavy-rain'), 13, EN)).toBe('Heavy rain from 16:00');
    expect(said(spell(25, 30, 'snow'))).toBe('Schnee ab 1 Uhr');
    expect(said(spell(26, 30, 'rain'))).toBe('Bleibt trocken');
  });

  it('says when it ends, but not for a single dry hour', () => {
    const rain = spell(12, 21, 'rain');

    expect(said({ ...rain, 15: 'cloudy' })).toBe('Trocken ab 21 Uhr');
    expect(said({ ...rain, 15: 'cloudy', 16: 'fog' })).toBe('Trocken ab 15 Uhr');
    expect(said(spell(12, 21, 'rain'), 13, EN)).toBe('Dry from 21:00');
  });

  it('says that it goes on', () => {
    expect(said(spell(12, 40, 'rain'))).toBe('Weiter Regen');
    expect(said(spell(12, 40, 'freezing-rain'))).toBe('Weiter gefrierender Regen');
    expect(said(spell(12, 40, 'heavy-rain'))).toBe('Weiter starker Regen');
    expect(said(spell(12, 40, 'freezing-rain'), 13, EN)).toBe('Freezing rain continuing');
  });

  it('says that it stays dry', () => {
    expect(said({})).toBe('Bleibt trocken');
    expect(said({}, 13, EN)).toBe('Staying dry');
  });

  it('names midnight', () => {
    expect(said(spell(24, 30, 'rain'))).toBe('Regen ab 0 Uhr');
    expect(said(spell(24, 30, 'rain'), 13, EN)).toBe('Rain from 00:00');
  });

  it('never calls an unknown hour dry', () => {
    expect(said({ 13: null })).toBeNull();
    expect(said({ 20: null })).toBeNull();
    expect(said({ 15: null, ...spell(16, 21, 'rain') })).toBe('Regen ab 16 Uhr');
    expect(said({ ...spell(12, 16, 'rain'), ...spell(16, 40, null) })).toBeNull();
    expect(said({ ...spell(12, 16, 'rain'), 17: null })).toBe('Trocken ab 18 Uhr');
  });
});

describe('steps', () => {
  const clocks = (run: Forecast, now: number) =>
    steps(run, now).map((step) => localTime(run.timeZone).clock(step.time));

  it('are the next full hour and three more, three hours apart', () => {
    const run = forecast((index) => ({ temperature: index }));

    expect(steps(run, at(13, 20)).map((step) => step.temperature)).toEqual([14, 17, 20, 23]);
    expect(clocks(run, at(13, 59))).toEqual(['14:00', '17:00', '20:00', '23:00']);
    // the hour that has just begun is "now"
    expect(clocks(run, at(14))).toEqual(['15:00', '18:00', '21:00', '00:00']);
    expect(clocks(run, at(20, 5))).toEqual(['21:00', '00:00', '03:00', '06:00']);
  });

  it('are labelled in the time of the property', () => {
    const run = forecast(undefined, {
      midnight: '2026-12-23T11:00:00Z',
      timeZone: 'Pacific/Auckland',
    });

    expect(clocks(run, Date.parse('2026-12-23T11:10:00Z'))).toEqual([
      '01:00',
      '04:00',
      '07:00',
      '10:00',
    ]);
  });

  it.each([
    [
      'skipped',
      '2027-03-26T23:00:00Z',
      '2027-03-27T21:20:00Z',
      ['23:00', '03:00', '06:00', '09:00'],
    ],
    [
      'repeated',
      '2026-10-23T22:00:00Z',
      '2026-10-24T20:20:00Z',
      ['23:00', '02:00', '04:00', '07:00'],
    ],
  ])('stay three hours apart in the night an hour is %s', (_, midnight, now, expected) => {
    const run = forecast(undefined, { midnight });
    const times = steps(run, Date.parse(now)).map((step) => step.time);

    expect(clocks(run, Date.parse(now))).toEqual(expected);
    expect(times.slice(1).map((time, i) => time - times[i]!)).toEqual(Array(3).fill(3 * HOUR_MS));
  });

  it('show the heaviest of their three hours', () => {
    const run = weather({ 15: 'overcast', 16: 'rain', 17: 'thunderstorm', 19: 'fog', 20: 'snow' });

    expect(steps(run, at(13)).map((step) => step.condition)).toEqual([
      'rain',
      'thunderstorm',
      'snow',
      'clear',
    ]);
  });

  it('leave out what is not known, also past the end of the forecast', () => {
    const gaps = forecast((index) =>
      index === 14
        ? { temperature: null, condition: null }
        : index >= 17 && index < 20
          ? { condition: null }
          : {},
    );
    expect(steps(gaps, at(13)).slice(0, 2)).toMatchObject([
      { temperature: null, condition: 'clear' },
      { temperature: 10, condition: null },
    ]);

    const short = forecast(undefined, { length: 19 });
    expect(
      steps(short, at(13)).map(({ temperature, condition }) => [temperature, condition]),
    ).toEqual([
      [10, 'clear'],
      [10, 'clear'],
      [null, null],
      [null, null],
    ]);
  });
});

describe('days', () => {
  const symbol = (spells: Parameters<typeof weather>[0], hour = 0) =>
    days(weather(spells), at(hour))[0]!.condition;

  it('are seven, today first, and move on at midnight', () => {
    expect(days(forecast(), at(23, 59)).map((day) => day.date)).toEqual([
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
    ]);
    expect(days(forecast(), at(24))[0]!.date).toBe('2026-12-25');
  });

  it.each([
    ['2027-03-27T23:00:00Z', '2027-03-28', 23],
    ['2026-10-24T22:00:00Z', '2026-10-25', 25],
  ])('have all of their hours when the clocks change', (midnight, date, count) => {
    const run = forecast((index) => ({ temperature: index }), { midnight });
    const [today, tomorrow] = days(run, Date.parse(midnight));

    expect(today).toMatchObject({ date, low: 0, high: count - 1 });
    expect(today!.hours).toHaveLength(count);
    expect(tomorrow).toMatchObject({ low: count, high: count + 23 });
  });

  it('show the heaviest weather that lasts three hours by day', () => {
    expect(symbol({ ...spell(8, 11, 'rain'), ...spell(12, 15, 'snow') })).toBe('snow');
    expect(symbol({ ...spell(8, 11, 'rain'), ...spell(12, 14, 'snow') })).toBe('rain');
    expect(symbol({ 8: 'thunderstorm', ...spell(12, 18, 'snow') })).toBe('thunderstorm');
    expect(symbol({ 8: 'freezing-rain', ...spell(12, 18, 'snow') })).toBe('freezing-rain');
    // at night nobody is out
    expect(symbol({ ...spell(0, 6, 'snow'), 22: 'thunderstorm', 23: 'snow' })).toBe('clear');
    expect(symbol(spell(3, 8, 'snow'))).toBe('clear');
  });

  it('count the hours of heavier precipitation for the lighter', () => {
    const wet = (...conditions: Condition[]) =>
      symbol({
        ...spell(6, 22, 'overcast'),
        ...Object.fromEntries(conditions.map((one, i) => [8 + i, one])),
      });

    expect(wet('drizzle', 'drizzle', 'rain', 'rain')).toBe('drizzle');
    expect(wet('drizzle', 'rain', 'showers', 'heavy-rain')).toBe('rain');
    expect(wet('drizzle', 'drizzle', 'rain', 'rain', 'rain')).toBe('rain');
    expect(wet('heavy-rain', 'drizzle', 'drizzle')).toBe('drizzle');
    expect(wet('rain', 'rain')).toBe('overcast');
    expect(wet('rain', 'drizzle')).toBe('overcast');
    expect(wet('snow', 'rain')).toBe('overcast');
    expect(wet('drizzle', 'drizzle', 'thunderstorm')).toBe('thunderstorm');
    expect(wet('freezing-rain')).toBe('freezing-rain');
    // fog is no precipitation
    expect(wet('fog', 'fog', 'rain', 'rain')).toBe('overcast');
    expect(wet('fog', 'fog', 'fog', 'rain', 'rain')).toBe('fog');
  });

  it('show sleet when only snow and rain together last three hours', () => {
    expect(symbol({ ...spell(8, 10, 'snow'), ...spell(10, 12, 'rain') })).toBe('sleet');
    expect(symbol({ ...spell(8, 10, 'snow'), 10: 'drizzle' })).toBe('sleet');
    expect(symbol({ ...spell(8, 10, 'snow'), 10: 'sleet' })).toBe('sleet');
    expect(symbol({ ...spell(8, 10, 'snow'), ...spell(10, 13, 'rain') })).toBe('rain');
    expect(symbol({ ...spell(8, 11, 'snow'), ...spell(11, 14, 'rain') })).toBe('snow');
    expect(symbol({ 8: 'snow', ...spell(9, 11, 'rain') })).toBe('sleet');
  });

  it('show the rain that lasts without the hours of snow and sleet', () => {
    expect(symbol({ 6: 'snow', ...spell(7, 9, 'rain'), ...spell(9, 19, 'drizzle') })).toBe(
      'drizzle',
    );
    expect(symbol({ 6: 'sleet', ...spell(7, 9, 'heavy-rain'), ...spell(9, 17, 'rain') })).toBe(
      'rain',
    );
    expect(symbol({ ...spell(6, 8, 'snow'), 8: 'sleet', ...spell(9, 19, 'rain') })).toBe('sleet');
  });

  it('show the most frequent cloud cover otherwise, of two the heavier', () => {
    expect(symbol({ ...spell(6, 15, 'cloudy'), ...spell(15, 17, 'rain') })).toBe('cloudy');
    expect(symbol(spell(6, 14, 'overcast'))).toBe('overcast');
  });

  it('count for today only the hours to come, but the whole day for high and low', () => {
    const run = forecast((index) => ({
      temperature: index === 4 ? -3 : index === 12 ? 15 : 10,
      condition: index < 14 ? 'thunderstorm' : 'cloudy',
      precipitation: index < 14 ? 90 : 20,
      wind: index < 14 ? 60 : 12,
    }));

    expect(days(run, at(13, 59))[0]).toMatchObject({ condition: 'thunderstorm', wind: 60 });
    expect(days(run, at(14))[0]).toMatchObject({
      condition: 'cloudy',
      precipitation: 20,
      wind: 12,
      high: 15,
      low: -3,
    });
  });

  it('have a symbol until midnight', () => {
    expect(symbol(spell(23, 24, 'rain'), 23)).toBe('rain');
    // two hours each of the four left, none lasting and no cloud cover
    expect(symbol({ ...spell(18, 20, 'rain'), ...spell(20, 22, 'fog') }, 18)).toBe('rain');
  });

  it('have no high and low when hours of the day are not known', () => {
    const late = forecast((index) =>
      index < 11 ? { temperature: null, condition: null, precipitation: null, wind: null } : {},
    );
    expect(days(late, at(14))[0]).toMatchObject({ high: null, low: null, condition: 'clear' });
    expect(days(late, at(14))[1]).toMatchObject({ high: 10, low: 10 });

    const short = days(forecast(undefined, { length: 30 }), at(14));
    expect(short[1]).toMatchObject({ high: null, low: null, condition: null });
    expect(short[6]).toMatchObject({
      date: '2026-12-30',
      hours: [],
      high: null,
      low: null,
      condition: null,
      precipitation: null,
      wind: null,
      sunrise: null,
    });
  });
});

describe('the night', () => {
  const sunDay = (date: string, sunrise: string | null, sunset: string | null) =>
    ({
      date,
      sunrise: sunrise && Date.parse(sunrise),
      sunset: sunset && Date.parse(sunset),
    }) as Forecast['sun'][number];
  const run = forecast(undefined, {
    sun: [
      sunDay('2026-12-24', '2026-12-24T07:03:00Z', '2026-12-24T15:15:00Z'),
      sunDay('2026-12-25', '2026-12-25T07:03:00Z', '2026-12-25T15:16:00Z'),
    ],
  });

  it('is from sunset to sunrise', () => {
    expect(isNight(run, at(8, 2))).toBe(true);
    expect(isNight(run, at(8, 3))).toBe(false);
    expect(isNight(run, at(16, 14))).toBe(false);
    expect(isNight(run, at(16, 15))).toBe(true);
    expect(isNight(run, at(47))).toBe(true);
  });

  it("goes by the step's own hour", () => {
    // most of the hour from 16:00 is after sunset, most of that from 8:00 after sunrise
    expect(steps(run, at(12, 30)).map((step) => step.night)).toEqual([false, true, true, true]);
    expect(steps(run, at(31)).map((step) => step.night)).toEqual([false, false, false, true]);
  });

  it('names clear weather otherwise', () => {
    expect(conditionName('clear', false, DE)).toBe('Sonnig');
    expect(conditionName('clear', true, DE)).toBe('Klar');
    expect(conditionName('rain', true, EN)).toBe('Rain');
  });

  it('knows which of sunrise and sunset is next', () => {
    expect(nextSunEvent(run, at(12))).toEqual({ kind: 'sunset', time: at(16, 15) });
    expect(nextSunEvent(run, at(16, 15))).toEqual({ kind: 'sunrise', time: at(32, 3) });
    expect(nextSunEvent(run, at(47))).toBeNull();
  });

  it('lasts all day in the polar night and never comes on a polar day', () => {
    const tromso = (date: string) =>
      forecast(undefined, { timeZone: 'Europe/Oslo', sun: [sunDay(date, null, null)] });

    expect(isNight(tromso('2026-12-24'), Date.parse('2026-12-24T11:00:00Z'))).toBe(true);
    expect(isNight(tromso('2026-06-21'), Date.parse('2026-06-21T23:30:00+02:00'))).toBe(false);
    expect(nextSunEvent(tromso('2026-06-21'), Date.parse('2026-06-21T11:00:00Z'))).toBeNull();
  });

  it('begins only after midnight where the sun sets that late', () => {
    const reykjavik = forecast(undefined, {
      timeZone: 'Atlantic/Reykjavik',
      sun: [
        sunDay('2026-06-21', '2026-06-21T02:55:00Z', '2026-06-22T00:04:00Z'),
        sunDay('2026-06-22', '2026-06-22T02:55:00Z', '2026-06-23T00:04:00Z'),
      ],
    });

    expect(isNight(reykjavik, Date.parse('2026-06-22T00:03:00Z'))).toBe(false);
    expect(isNight(reykjavik, Date.parse('2026-06-22T00:30:00Z'))).toBe(true);
  });
});

describe('texts', () => {
  it('round degrees, with a real minus and never a negative zero', () => {
    expect(degrees(-0.4)).toBe('0°');
    expect(degrees(-0)).toBe('0°');
    expect(degrees(0.49)).toBe('0°');
    expect(degrees(-4.6)).toBe('−5°');
    expect(degrees(24.5)).toBe('25°');
    expect(degrees(null)).toBe('–');
  });

  it('write a time as each language does', () => {
    expect(timeInText(at(9), BERLIN, DE)).toBe('9 Uhr');
    expect(timeInText(at(16, 15), BERLIN, DE)).toBe('16:15 Uhr');
    expect(timeInText(at(9), BERLIN, EN)).toBe('09:00');
  });

  it('name every condition in both languages', () => {
    for (const condition of CONDITIONS) {
      expect(conditionName(condition, false, DE)).not.toBe('');
      expect(conditionName(condition, false, EN)).not.toBe(conditionName(condition, false, DE));
    }
  });
});
