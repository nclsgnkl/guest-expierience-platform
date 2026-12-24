import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LIVE_WAITING, type LiveState } from '../../core/modules/module-api';
import { HOUR_MS } from './forecast';
import { WeatherModuleComponent } from './weather-module.component';
import { WEATHER_LIVE, WEATHER_MODULE } from './weather.definition';

/** 14:20 on a Thursday at the property. */
const NOW = Date.parse('2026-12-24T13:20:00Z');
/** 1 h ahead of the server: only the server's clock counts. */
const DEVICE_NOW = NOW + HOUR_MS;
const MIDNIGHT = Date.parse('2026-12-23T23:00:00Z');
const DAYS = 7;

const UNAVAILABLE = 'Wetter gerade nicht verfügbar';
const NEXT = 'Nächste 24 Stunden';

const iso = (time: number) => new Date(time).toISOString();

interface HourWire {
  time: string;
  temperature: number | null;
  condition: string | null;
  precipitation: number | null;
  wind: number | null;
  gust: number | null;
}
const UNKNOWN = { temperature: null, condition: null, precipitation: null, wind: null, gust: null };

/** Seven days, dry and between 0° and 9°, but for `changes`, by the hour from midnight. */
function hours(changes: Record<number, Partial<HourWire>> = {}): HourWire[] {
  return Array.from({ length: DAYS * 24 }, (_, i) => ({
    time: iso(MIDNIGHT + i * HOUR_MS),
    temperature: i % 24 === 14 ? 9 : i % 24 === 3 ? 0 : 5,
    condition: 'cloudy',
    precipitation: 5,
    wind: 11.6,
    gust: 20,
    ...changes[i],
  }));
}

const ANSWER = {
  serverTime: iso(NOW),
  loading: false,
  timeZone: 'Europe/Berlin',
  issuedAt: '2026-12-24T09:00:00Z',
  hours: hours(),
  sun: Array.from({ length: DAYS }, (_, i) => ({
    date: `2026-12-${24 + i}`,
    sunrise: `2026-12-${24 + i}T07:03:00Z`,
    sunset: `2026-12-${24 + i}T15:15:00Z`,
  })),
};
const NOTHING = { issuedAt: null, hours: null, sun: null };

/** What a screen reader gets: nothing of what fades or counts. */
function said(element: Element | null): string | null {
  const copy = element?.cloneNode(true) as Element | undefined;
  copy?.querySelectorAll('[aria-hidden=true]').forEach((hidden) => hidden.remove());
  return copy?.textContent.trim() ?? null;
}

describe('WeatherModuleComponent', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(DEVICE_NOW);
    TestBed.resetTestingModule();
  });

  afterEach(() => vi.useRealTimers());

  const live = (rest: object = {}, state: Partial<LiveState> = {}): LiveState => {
    const data = WEATHER_LIVE.parse({ ...ANSWER, ...rest });
    expect(data).not.toBeNull();
    return { data, receivedAt: Date.now(), failed: false, ...state };
  };

  function render(state: LiveState, language = 'de') {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(WeatherModuleComponent);
    fixture.componentRef.setInput(
      'content',
      WEATHER_MODULE.resolve({ place: 'Pentling' }, (text) => text[language]!),
    );
    const element = fixture.nativeElement as HTMLElement;
    const text = (selector: string) => said(element.querySelector(selector));
    const buttons = () => [...element.querySelectorAll('button')];
    const update = (next: LiveState) => {
      fixture.componentRef.setInput('live', next);
      fixture.detectChanges();
    };
    update(state);
    return {
      update,
      temperature: () => text('.weather__temperature'),
      condition: () => text('.weather__condition'),
      place: () => text('.weather__place'),
      hint: () => text('.weather__hint'),
      facts: () =>
        Object.fromEntries(
          [...element.querySelectorAll('dl > div')].map((fact) => [
            fact.querySelector('dt')!.textContent,
            fact.querySelector('dd')!.textContent,
          ]),
        ) as Record<string, string>,
      buttons,
      days: () => buttons().map((day) => day.getAttribute('aria-label')),
      chosen: () => buttons().findIndex((day) => day.getAttribute('aria-pressed') === 'true'),
      choose(day: number) {
        buttons()[day]!.click();
        fixture.detectChanges();
      },
      title: () => text('h2'),
      summary: () => text('.weather__summary'),
      columns: () =>
        [...element.querySelectorAll('ol li')].map((column) => [
          said(column.querySelector('.weather__time')),
          said(column.querySelector('.weather__value')),
          column.querySelector('[role=img]')?.getAttribute('aria-label') ?? null,
          said(column.querySelector('.weather__chance')),
        ]),
      moves: () => element.querySelector('.weather__course--moves') !== null,
      /** What the first column counts to: temperature and risk. */
      counts: () =>
        ['value', 'chance'].map(
          (part) =>
            element
              .querySelector<HTMLElement>(`li:first-child > .weather__${part} .weather__count`)
              ?.style.getPropertyValue('--weather-count') ?? null,
        ),
      firstSymbol: () => element.querySelector('ol app-weather-picture'),
      sources: () => text('.weather__sources'),
      message: () => text('p.weather__message'),
      waits: () => element.querySelector('app-loading-spinner') !== null,
      pass(ms: number) {
        vi.advanceTimersByTime(ms);
        fixture.detectChanges();
      },
    };
  }

  it("shows now by the box's clock, with the values of today", () => {
    const rain = { condition: 'rain', precipitation: 75 };
    const section = render(live({ hours: hours({ 16: rain, 17: rain, 18: rain }) }));

    expect(section.place()).toBe('Pentling');
    expect(section.temperature()).toBe('9°');
    expect(section.condition()).toBe('Stark bewölkt');
    expect(section.hint()).toBe('Regen ab 16 Uhr');
    expect(section.facts()).toEqual({
      'Höchst / Tiefst': '9° / 0°',
      Wind: '12 km/h',
      'Niederschlag heute': '75\u202f%',
      Sonnenuntergang: '16:15 Uhr',
    });
    expect(section.sources()).toContain('Vorhersage von heute, 10:00 Uhr');
  });

  it('says that it stays dry, names strong gusts, and the sunrise after sunset', () => {
    const section = render(live({ hours: hours({ 17: { gust: 39.6 } }) }));
    expect(section.hint()).toBe('Bleibt trocken');

    section.pass(3 * HOUR_MS);

    expect(section.facts()['Wind']).toBe('12 km/h, Böen 40');
    expect(section.facts()['Sonnenaufgang']).toBe('08:03 Uhr');
  });

  it('names every day with its weather for screen readers, a risk from 10 %', () => {
    const sleet = { condition: 'sleet', precipitation: 45 };
    const section = render(live({ hours: hours({ 34: sleet, 35: sleet, 36: sleet }) }));

    expect(section.days()).toHaveLength(7);
    expect(section.days().slice(0, 3)).toEqual([
      'Heute, Stark bewölkt, Min. 0°, Max. 9°',
      'Freitag, Schneeregen, Niederschlag 45\u202f%, Min. 0°, Max. 9°',
      'Samstag, Stark bewölkt, Min. 0°, Max. 9°',
    ]);
  });

  it('shows the next 24 hours, and a chosen day from midnight to midnight', () => {
    const section = render(
      live({ hours: hours({ 17: { condition: 'rain', precipitation: 60 } }) }),
    );

    expect(section.chosen()).toBe(0);
    expect(section.title()).toBe(NEXT);
    expect(section.summary()).toBe('Heute: Stark bewölkt · Wind bis 12 km/h · Sonne 08:03 – 16:15');
    expect(section.columns()).toHaveLength(12);
    expect(section.columns().slice(0, 2)).toEqual([
      ['Jetzt', '9°', 'Stark bewölkt', ''],
      ['16:00', '5°', 'Regen', '60\u202f%'],
    ]);
    expect(section.columns()[5]![0]).toBe('Fr');

    section.choose(6);
    expect(section.chosen()).toBe(6);
    expect(section.title()).toBe('Mittwoch, 30. Dezember');
    expect(section.summary()).toBe('Stark bewölkt · Wind bis 12 km/h · Sonne 08:03 – 16:15');
    expect(section.columns().map(([time]) => time)).toEqual(
      Array.from({ length: 12 }, (_, i) => `${String(2 * i).padStart(2, '0')}:00`),
    );

    section.choose(0);
    expect(section.title()).toBe(NEXT);
  });

  it('keeps the chosen day over new data and midnight, until the day is over', () => {
    const section = render(live());
    section.choose(1);

    section.update(live({ hours: hours({ 30: { temperature: 7 } }) }));
    expect(section.title()).toBe('Freitag, 25. Dezember');
    expect(section.columns()[3]![1]).toBe('7°');

    section.pass(10 * HOUR_MS);
    expect(section.chosen()).toBe(0);
    expect(section.title()).toBe(NEXT);

    section.pass(24 * HOUR_MS);
    expect(section.chosen()).toBe(0);
    expect(section.days()[0]).toMatch(/^Heute/);
  });

  it('opens with today again after leaving', () => {
    const first = render(live());
    first.choose(3);
    TestBed.resetTestingModule();

    expect(render(live()).chosen()).toBe(0);
  });

  it('says what is not known, without a number or a range for it', () => {
    const changes = Object.fromEntries([0, 1, 2, 14, 18, 19].map((hour) => [hour, UNKNOWN]));
    const section = render(live({ hours: hours(changes) }));

    expect(section.temperature()).toBe('–');
    expect(section.condition()).toBeNull();
    expect(section.hint()).toBeNull();
    expect(section.facts()).toMatchObject({ 'Höchst / Tiefst': '–', Wind: '–' });
    expect(section.days()[0]).toBe('Heute, Stark bewölkt');
    expect(section.buttons()[0]!.querySelector('i')).toBeNull();
    expect(section.columns()[2]).toEqual(['18:00', '–', null, '–']);
  });

  it('moves to the values of the last of several days, also below zero', () => {
    const section = render(
      live({
        hours: hours({
          24: { temperature: 21.4, precipitation: 80 },
          48: { temperature: -12.6, precipitation: 30 },
          72: { temperature: -0.4, precipitation: 7 },
        }),
      }),
    );
    expect(section.moves()).toBe(false);

    section.choose(1);
    expect(section.moves()).toBe(true);
    expect(section.counts()).toEqual(['21', '80']);

    section.choose(3);
    expect(section.counts()).toEqual(['0', '7']);
    expect(section.columns()[0]!.slice(1)).toEqual(['0°', 'Stark bewölkt', '']);

    section.choose(2);
    expect(section.moves()).toBe(true);
    expect(section.counts()).toEqual(['-13', '30']);
    expect(section.columns()[0]!.slice(1)).toEqual(['−13°', 'Stark bewölkt', '30\u202f%']);
  });

  it('changes at once to and from a day with a gap, and counts nothing unknown', () => {
    const section = render(live({ hours: hours({ 48: UNKNOWN, 49: UNKNOWN }) }));

    section.choose(2);
    expect(section.moves()).toBe(false);
    expect(section.counts()).toEqual([null, null]);
    expect(section.columns()[0]).toEqual(['00:00', '–', null, '–']);

    section.choose(3);
    expect(section.moves()).toBe(false);
    section.choose(4);
    expect(section.moves()).toBe(true);
  });

  it('goes on moving while only the clock does, and takes new data over at once', () => {
    const section = render(live());
    section.choose(1);

    section.pass(10_000);
    expect(section.moves()).toBe(true);

    section.update(live({ hours: hours({ 24: { temperature: 7 } }) }));
    expect(section.moves()).toBe(false);
    expect(section.counts()[0]).toBe('7');
  });

  it('leaves a symbol alone that looks the same, by day and by night', () => {
    const section = render(
      live({ hours: hours({ 14: { condition: 'rain' }, 24: { condition: 'rain' } }) }),
    );
    const rain = section.firstSymbol();

    section.choose(1);
    expect(section.firstSymbol()).toBe(rain);

    section.choose(2);
    expect(section.firstSymbol()).not.toBe(rain);
  });

  it('locks nothing without the box, moves on, and names the day of an older forecast', () => {
    const section = render(live({}, { offline: true, failed: true }));

    section.pass(11 * HOUR_MS);

    expect(section.buttons().every((day) => !day.disabled)).toBe(true);
    section.choose(5);
    expect(section.title()).toBe('Mittwoch, 30. Dezember');
    expect(section.sources()).toContain('Vorhersage von Donnerstag, 10:00 Uhr');
  });

  it('says so once the forecast has expired while open, and shows nothing of it', () => {
    const section = render(live());

    section.pass(45 * HOUR_MS);

    expect(section.message()).toBe(UNAVAILABLE);
    expect(section.temperature()).toBeNull();
    expect(section.buttons()).toHaveLength(0);

    section.update(live({ serverTime: iso(NOW), issuedAt: iso(NOW) }));
    expect(section.temperature()).toBe('9°');
  });

  it('waits in place for a new station, unless the box is gone or has nothing', () => {
    const section = render(live());

    section.update(live({ ...NOTHING, loading: true }, { pending: true }));
    expect(section.waits()).toBe(true);
    expect(section.buttons()).toHaveLength(0);

    // not yet shown long enough to be held
    section.update(live({ ...NOTHING, loading: true }, { offline: true }));
    expect(section.message()).toBe(UNAVAILABLE);

    section.update(LIVE_WAITING);
    expect(section.waits()).toBe(true);

    section.update(live(NOTHING));
    expect(section.message()).toBe(UNAVAILABLE);
  });

  it('speaks English', () => {
    const section = render(live({ issuedAt: iso(NOW - 15 * HOUR_MS) }), 'en');

    expect(section.hint()).toBe('Staying dry');
    expect(section.facts()).toMatchObject({ 'Precipitation today': '5%', Sunset: '16:15' });
    expect(section.days()[1]).toBe('Friday, Mostly cloudy, Min 0°, Max 9°');
    expect(section.columns()[0]![0]).toBe('Now');
    expect(section.sources()).toContain('Forecast from Wednesday, 23:20');
    section.choose(1);
    expect(section.title()).toMatch(/^Friday,? 25 December$/);
  });
});
