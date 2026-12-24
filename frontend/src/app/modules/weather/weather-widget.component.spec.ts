import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LIVE_WAITING, type LiveState } from '../../core/modules/module-api';
import { HOUR_MS } from './forecast';
import { WeatherWidgetComponent } from './weather-widget.component';
import { WEATHER_LIVE, WEATHER_MODULE } from './weather.definition';

/** 14:20 at the property. */
const NOW = Date.parse('2026-12-24T13:20:00Z');
/** 1 h ahead of the server: only the server's clock counts. */
const DEVICE_NOW = NOW + HOUR_MS;
const MIDNIGHT = Date.parse('2026-12-23T23:00:00Z');

const UNAVAILABLE = 'Gerade nicht verfügbar';
const SOURCE = 'Quelle: Deutscher Wetterdienst';

const iso = (time: number) => new Date(time).toISOString();

type HourWire = { time: string; temperature: number | null; condition: string | null };

/** 72 hours from midnight, dry and 5° but for `changes`, by the hour of today. */
function hours(changes: Record<number, Partial<HourWire>> = {}): HourWire[] {
  return Array.from({ length: 72 }, (_, i) => ({
    time: iso(MIDNIGHT + i * HOUR_MS),
    temperature: 5,
    condition: 'cloudy',
    ...changes[i],
  }));
}

const ANSWER = {
  serverTime: iso(NOW),
  loading: false,
  timeZone: 'Europe/Berlin',
  issuedAt: '2026-12-24T09:00:00Z',
  hours: hours({ 14: { temperature: 7.6 }, 12: { temperature: 9.2 }, 3: { temperature: -1.4 } }),
  sun: ['24', '25', '26'].map((day) => ({
    date: `2026-12-${day}`,
    sunrise: `2026-12-${day}T07:03:00Z`,
    sunset: `2026-12-${day}T15:15:00Z`,
  })),
};
const NOTHING = { issuedAt: null, hours: null, sun: null };

describe('WeatherWidgetComponent', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(DEVICE_NOW);
    TestBed.resetTestingModule();
  });

  afterEach(() => vi.useRealTimers());

  const live = (rest: object = {}, state: Partial<LiveState> = {}): LiveState => {
    const data = WEATHER_LIVE.parse({ ...ANSWER, ...rest });
    expect(data).not.toBeNull();
    return { data, receivedAt: DEVICE_NOW, failed: false, ...state };
  };

  function render(state: LiveState, language = 'de') {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(WeatherWidgetComponent);
    fixture.componentRef.setInput(
      'content',
      WEATHER_MODULE.resolve({ place: 'Pentling' }, (text) => text[language]!),
    );
    const element = fixture.nativeElement as HTMLElement;
    const text = (selector: string) => element.querySelector(selector)?.textContent?.trim() ?? null;
    const update = (next: LiveState) => {
      fixture.componentRef.setInput('live', next);
      fixture.detectChanges();
    };
    update(state);
    return {
      update,
      temperature: () => text('.weather__temperature'),
      condition: () => text('.weather__condition'),
      hint: () => text('.weather__hint'),
      range: () => text('.weather__range'),
      source: () => text('.weather__source'),
      message: () => text('p.weather__message'),
      picture: () => element.querySelector('.weather__picture') !== null,
      steps: () =>
        [...element.querySelectorAll('li')].map((step) => [
          step.querySelector('span')!.textContent,
          step.querySelector('[role=img]')?.getAttribute('aria-label') ?? null,
          step.querySelector('b')!.textContent,
        ]),
      waits: () => element.querySelector('app-loading-spinner') !== null,
      pass(ms: number) {
        vi.advanceTimersByTime(ms);
        fixture.detectChanges();
      },
    };
  }

  it("shows now by the box's clock, today's highest and lowest, and four steps", () => {
    const widget = render(
      live({
        hours: hours({
          14: { temperature: 7.6 },
          12: { temperature: 9.2 },
          3: { temperature: -1.4 },
          22: { condition: 'clear' },
          23: { condition: 'clear' },
          21: { condition: 'clear' },
        }),
      }),
    );

    expect(widget.temperature()).toBe('8°');
    expect(widget.condition()).toBe('Stark bewölkt');
    expect(widget.picture()).toBe(true);
    expect(widget.range()).toMatch(/^Max\. 9°\s*Min\. −1°$/);
    expect(widget.steps()).toEqual([
      ['15:00', 'Stark bewölkt', '5°'],
      ['18:00', 'Stark bewölkt', '5°'],
      ['21:00', 'Klar', '5°'],
      ['00:00', 'Stark bewölkt', '5°'],
    ]);
    expect(widget.source()).toBe(SOURCE);
  });

  it('names precipitation only when it begins or ends', () => {
    const rain = { condition: 'rain' };
    const allRain = Object.fromEntries(Array.from({ length: 72 }, (_, i) => [i, rain]));
    const widget = render(live());
    expect(widget.hint()).toBeNull();

    widget.update(live({ hours: hours({ 16: rain }) }));
    expect(widget.hint()).toBe('Regen ab 16 Uhr');

    widget.update(live({ hours: hours({ 14: rain, 15: rain }) }));
    expect(widget.hint()).toBe('Trocken ab 16 Uhr');

    widget.update(live({ hours: hours(allRain) }));
    expect(widget.hint()).toBeNull();
  });

  it('leaves out what is not known and keeps the four steps', () => {
    const unknown = { temperature: null, condition: null };
    const widget = render(
      live({ hours: hours({ 14: { condition: null }, 15: unknown, 16: unknown, 17: unknown }) }),
    );

    expect(widget.temperature()).toBe('5°');
    expect(widget.condition()).toBeNull();
    expect(widget.picture()).toBe(false);
    expect(widget.range()).toBeNull();
    expect(widget.steps()[0]).toEqual(['15:00', null, '–']);
    expect(widget.steps()).toHaveLength(4);
  });

  it('moves on without the box, and names the time of a forecast older than 12 hours', () => {
    const widget = render(live({}, { offline: true, failed: true }));

    widget.pass(8 * HOUR_MS);

    expect(widget.steps()[0]![0]).toBe('23:00');
    expect(widget.source()).toBe(`${SOURCE}, Do., 10:00`);
  });

  it('says so once the forecast has expired while open, and shows nothing of it', () => {
    const widget = render(live());

    widget.pass(45 * HOUR_MS);

    expect(widget.message()).toBe(UNAVAILABLE);
    expect(widget.temperature()).toBeNull();
    expect(widget.source()).toBeNull();
  });

  it('waits in place for a new station, unless the box is gone or has nothing', () => {
    const widget = render(live());

    widget.update(live({ ...NOTHING, loading: true }, { pending: true }));
    expect(widget.waits()).toBe(true);
    expect(widget.message()).toBeNull();

    // not yet shown long enough to be held
    widget.update(live({ ...NOTHING, loading: true }, { offline: true }));
    expect(widget.message()).toBe(UNAVAILABLE);

    widget.update(LIVE_WAITING);
    expect(widget.waits()).toBe(true);

    widget.update(live(NOTHING));
    expect(widget.message()).toBe(UNAVAILABLE);
  });

  it('speaks English', () => {
    const widget = render(
      live({ hours: hours({ 16: { condition: 'snow' } }), issuedAt: iso(NOW - 13 * HOUR_MS) }),
      'en',
    );

    expect(widget.hint()).toBe('Snow from 16:00');
    expect(widget.steps()[0]).toEqual(['15:00', 'Snow', '5°']);
    expect(widget.source()).toBe('Source: Deutscher Wetterdienst, Thu, 01:20');
  });
});
