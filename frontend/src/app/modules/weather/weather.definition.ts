import type { LiveSource, ModuleDefinition } from '../../core/modules/module-api';
import { CONDITIONS, HOUR_MS, type Forecast, type Hour, type SunDay } from './forecast';
import { WeatherModuleComponent } from './weather-module.component';
import { WeatherWidgetComponent } from './weather-widget.component';
import { WEATHER_TEXTS, type WeatherTexts } from './weather.texts';

export interface WeatherContent {
  /** The place as the guest reads it. */
  readonly place: string;
}

export interface WeatherScreen extends WeatherContent {
  readonly texts: WeatherTexts;
}

type Fields = Record<string, unknown>;

function fields(value: unknown): Fields | null {
  return typeof value === 'object' && value !== null ? (value as Fields) : null;
}

const missing = (value: unknown) => value === undefined || value === null;

/** Epoch ms. */
function instant(value: unknown): number | null {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? null : time;
}

function isZone(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const VALUES = ['temperature', 'precipitation', 'wind', 'gust'] as const;

function hour(value: unknown): Hour | null {
  const entry = fields(value);
  const time = instant(entry?.['time']);
  if (
    entry === null ||
    time === null ||
    VALUES.some((name) => !missing(entry[name]) && !Number.isFinite(entry[name]))
  ) {
    return null;
  }
  const known = (name: (typeof VALUES)[number]) => (entry[name] as number | undefined) ?? null;
  return {
    time,
    temperature: known('temperature'),
    // one this build has no picture for is unknown, the rest of the hour is not
    condition: CONDITIONS.find((condition) => condition === entry['condition']) ?? null,
    precipitation: known('precipitation'),
    wind: known('wind'),
    gust: known('gust'),
  };
}

function sunDay(value: unknown): SunDay | null {
  const entry = fields(value);
  const date = entry?.['date'];
  const sunrise = instant(entry?.['sunrise']);
  const sunset = instant(entry?.['sunset']);
  return typeof date === 'string' &&
    (sunrise !== null || missing(entry?.['sunrise'])) &&
    (sunset !== null || missing(entry?.['sunset']))
    ? { date, sunrise, sunset }
    : null;
}

/** For the section and the widget: both get the same answer. */
export const WEATHER_LIVE: LiveSource<Forecast> = {
  parse(data) {
    const answer = fields(data);
    const serverTime = instant(answer?.['serverTime']);
    const timeZone = answer?.['timeZone'];
    // without the zone no hour could be named: the device's own may be another
    if (answer === null || serverTime === null || !isZone(timeZone)) {
      return null;
    }
    const base = { serverTime, timeZone, loading: answer['loading'] === true };
    if (missing(answer['hours'])) {
      return { ...base, issuedAt: null, hours: null, sun: [] };
    }
    const issuedAt = instant(answer['issuedAt']);
    const hours = Array.isArray(answer['hours']) ? answer['hours'].map(hour) : [null];
    const sun = Array.isArray(answer['sun']) ? answer['sun'].map(sunDay) : [null];
    return issuedAt === null || hours.includes(null) || sun.includes(null)
      ? null
      : { ...base, issuedAt, hours: hours as Hour[], sun: sun as SunDay[] };
  },
  pending: (forecast) => forecast.hours === null && forecast.loading,
  ready: ({ hours, serverTime }) =>
    hours?.some(
      ({ time, temperature, condition }) =>
        time + HOUR_MS > serverTime && (temperature !== null || condition !== null),
    ) ?? false,
};

function parse(view: unknown): WeatherContent | null {
  const place = fields(view)?.['place'];
  return typeof place === 'string' && place.trim() !== '' ? { place } : null;
}

export const WEATHER_MODULE: ModuleDefinition<WeatherContent, WeatherScreen> = {
  key: 'weather',
  parse,
  resolve: (content, text) => ({
    ...content,
    texts: Object.fromEntries(
      Object.entries(WEATHER_TEXTS).map(([key, value]) => [key, text(value)]),
    ) as WeatherTexts,
  }),
  component: WeatherModuleComponent,
  live: WEATHER_LIVE,
  widgets: {
    forecast: {
      component: WeatherWidgetComponent,
      height: 21,
      icon: 'phosphorCloudSun',
      live: WEATHER_LIVE,
    },
  },
};
