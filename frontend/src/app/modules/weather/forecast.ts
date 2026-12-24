import type { WeatherTexts } from './weather.texts';

/** From the lightest to the heaviest; the first four are nothing but cloud cover. */
export const CONDITIONS = [
  'clear',
  'partly-cloudy',
  'cloudy',
  'overcast',
  'fog',
  'drizzle',
  'rain',
  'showers',
  'heavy-rain',
  'sleet',
  'snow',
  'freezing-rain',
  'thunderstorm',
] as const;
export type Condition = (typeof CONDITIONS)[number];

/** What is `null` is not known. */
export interface Hour {
  /** When it begins, in epoch ms like every time here. */
  readonly time: number;
  /** In °C, not rounded. */
  readonly temperature: number | null;
  readonly condition: Condition | null;
  /** Risk in percent. */
  readonly precipitation: number | null;
  /** In km/h, not rounded, as is the gust. */
  readonly wind: number | null;
  readonly gust: number | null;
}

/** Both `null` on a day when the sun does not rise or does not set. */
export interface SunDay {
  /** The day at the property, as `2026-12-24`. */
  readonly date: string;
  readonly sunrise: number | null;
  readonly sunset: number | null;
}

export interface Forecast {
  readonly serverTime: number;
  /** Without hours: the box is loading them. */
  readonly loading: boolean;
  /** The property's; no time is ever shown in the device's own. */
  readonly timeZone: string;
  /** `null` exactly when `hours` is. */
  readonly issuedAt: number | null;
  /** From midnight on the day of the answer; `null`: there is no forecast. */
  readonly hours: readonly Hour[] | null;
  readonly sun: readonly SunDay[];
}

export const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const OLD_AFTER_MS = 12 * HOUR_MS;
const EXPIRED_AFTER_MS = 48 * HOUR_MS;

const HINT_HOURS = 12;
const STEPS = 4;
const STEP_HOURS = 3;
const DAYS = 7;
/** The hours of a day its symbol stands for: from 6 to 22. */
const DAY_FROM = 6;
const DAY_TO = 22;
const LASTING_HOURS = 3;
/** In percent. */
const NAMED_RISK = 10;

const weight = (condition: Condition) => CONDITIONS.indexOf(condition);
const isWet = (condition: Condition) => weight(condition) >= weight('drizzle');
const isFrozen = (condition: Condition) => condition === 'sleet' || condition === 'snow';
const isCloudCover = (condition: Condition) => weight(condition) <= weight('overcast');

/** The box's time, carried forward by this device's clock. */
export function boxTime(forecast: Forecast, receivedAt: number, deviceTime: number): number {
  return forecast.serverTime + deviceTime - receivedAt;
}

/** `old`: its time has to be named. `expired`: nothing of it may be shown any more. */
export function age(forecast: Forecast, now: number): 'fresh' | 'old' | 'expired' {
  if (forecast.issuedAt === null) {
    return 'expired';
  }
  // one from the future proves a wrong clock: which hour it is, is then unknown
  const passed = Math.abs(now - forecast.issuedAt);
  return passed > EXPIRED_AFTER_MS ? 'expired' : passed > OLD_AFTER_MS ? 'old' : 'fresh';
}

export const startOfHour = (time: number) => Math.floor(time / HOUR_MS) * HOUR_MS;

const hourAt = ({ hours }: Forecast, time: number): Hour | null =>
  hours?.find((hour) => hour.time === time) ?? null;

/** The hour that is running. */
export function currentHour(forecast: Forecast, now: number): Hour | null {
  return hourAt(forecast, startOfHour(now));
}

/** The heaviest of those known. */
export function heaviest(conditions: readonly (Condition | null)[]): Condition | null {
  return conditions.reduce(
    (worst, one) => (worst === null || (one !== null && weight(one) > weight(worst)) ? one : worst),
    null,
  );
}

/** The highest of those known. */
export function highest(values: readonly (number | null)[]): number | null {
  const known = values.filter((value) => value !== null);
  return known.length > 0 ? Math.max(...known) : null;
}

export type Hint =
  | { readonly kind: 'starts'; readonly condition: Condition; readonly time: number }
  | { readonly kind: 'ends'; readonly time: number }
  | { readonly kind: 'continues'; readonly condition: Condition }
  | { readonly kind: 'stays-dry' };

/** What the next 12 hours bring; `null` when too little is known to say it. */
export function hint(forecast: Forecast, now: number): Hint | null {
  const start = startOfHour(now);
  const next = Array.from(
    { length: HINT_HOURS + 1 },
    (_, ahead) => hourAt(forecast, start + ahead * HOUR_MS)?.condition ?? null,
  );
  const current = next[0]!;
  const allKnown = !next.includes(null);
  if (current === null) {
    return null;
  }
  if (isWet(current)) {
    const isDry = (condition: Condition | null | undefined) => !!condition && !isWet(condition);
    const dry = next.findIndex((condition, i) => isDry(condition) && isDry(next[i + 1]));
    if (dry > 0) {
      return { kind: 'ends', time: start + dry * HOUR_MS };
    }
    return allKnown ? { kind: 'continues', condition: current } : null;
  }
  const wet = next.findIndex((condition) => condition !== null && isWet(condition));
  if (wet > 0) {
    return { kind: 'starts', condition: next[wet]!, time: start + wet * HOUR_MS };
  }
  return allKnown ? { kind: 'stays-dry' } : null;
}

export interface Step {
  readonly time: number;
  /** At that hour. */
  readonly temperature: number | null;
  /** The heaviest of the three hours from there. */
  readonly condition: Condition | null;
  readonly night: boolean;
}

/** The widget's four steps, three hours apart, from the next full hour. */
export function steps(forecast: Forecast, now: number): readonly Step[] {
  const first = startOfHour(now) + HOUR_MS;
  return Array.from({ length: STEPS }, (_, step) => {
    const time = first + step * STEP_HOURS * HOUR_MS;
    const hours = Array.from({ length: STEP_HOURS }, (_, ahead) =>
      hourAt(forecast, time + ahead * HOUR_MS),
    );
    return {
      time,
      temperature: hours[0]?.temperature ?? null,
      condition: heaviest(hours.map((hour) => hour?.condition ?? null)),
      night: isNightHour(forecast, time),
    };
  });
}

export interface Day {
  /** At the property, as `2026-12-24`. */
  readonly date: string;
  /** All of its hours the forecast has, today's past ones too. */
  readonly hours: readonly Hour[];
  /** Like the risk and the wind: of today only from now on. Always by day. */
  readonly condition: Condition | null;
  readonly precipitation: number | null;
  readonly wind: number | null;
  /** Of the whole day; `null` unless every hour of it is known. */
  readonly high: number | null;
  readonly low: number | null;
  readonly sunrise: number | null;
  readonly sunset: number | null;
}

/** Seven days, today first, whatever the forecast knows of them. */
export function days(forecast: Forecast, now: number): readonly Day[] {
  const local = localTime(forecast.timeZone);
  const today = Date.parse(local.date(now));
  const byDate = new Map<string, Hour[]>();
  for (const hour of forecast.hours ?? []) {
    const date = local.date(hour.time);
    byDate.set(date, [...(byDate.get(date) ?? []), hour]);
  }
  return Array.from({ length: DAYS }, (_, ahead) => {
    const date = new Date(today + ahead * DAY_MS).toISOString().slice(0, 10);
    const hours = byDate.get(date) ?? [];
    const coming = hours.filter((hour) => hour.time + HOUR_MS > now);
    const awake = coming.filter(({ time }) => {
      const hour = local.hour(time);
      return hour >= DAY_FROM && hour < DAY_TO;
    });
    const temperatures = hours.map((hour) => hour.temperature);
    const whole =
      hours.length > 0 &&
      !temperatures.includes(null) &&
      local.date(hours[0]!.time - HOUR_MS) !== date &&
      local.date(hours.at(-1)!.time + HOUR_MS) !== date;
    const sun = forecast.sun.find((day) => day.date === date);
    return {
      date,
      hours,
      // late today only the rest of the night is left
      condition: dayCondition(awake.length > 0 || ahead > 0 ? awake : coming),
      precipitation: highest(coming.map((hour) => hour.precipitation)),
      wind: highest(coming.map((hour) => hour.wind)),
      high: whole ? Math.max(...(temperatures as number[])) : null,
      low: whole ? Math.min(...(temperatures as number[])) : null,
      sunrise: sun?.sunrise ?? null,
      sunset: sun?.sunset ?? null,
    };
  });
}

/**
 * The heaviest precipitation that lasts, lighter hours made up by heavier ones; else fog that lasts,
 * else the most frequent cloud cover; of two as frequent, the heavier.
 */
function dayCondition(hours: readonly Hour[]): Condition | null {
  const known = hours.map((hour) => hour.condition).filter((condition) => condition !== null);
  const worst = heaviest(known);
  if (worst === 'thunderstorm' || worst === 'freezing-rain') {
    return worst;
  }
  const enough = Math.min(LASTING_HOURS, known.length);
  const wet = known.filter(isWet).sort((a, b) => weight(b) - weight(a));
  // of the hours from the heaviest down, the one that completes the three
  const lasting = wet[enough - 1];
  if (lasting) {
    // Snow is no heavier rain: rain that lasts only together with snow would hide it.
    const lastingRain = wet.filter((condition) => !isFrozen(condition))[enough - 1];
    return isFrozen(lasting) || lasting === lastingRain ? lasting : 'sleet';
  }
  const count = (one: Condition) => known.filter((condition) => condition === one).length;
  if (known.length > 0 && count('fog') >= enough) {
    return 'fog';
  }
  const present = CONDITIONS.filter((condition) => known.includes(condition));
  const cloudCover = present.filter(isCloudCover);
  // a few hours of fog and precipitation leave no cloud cover to name
  return (cloudCover.length > 0 ? cloudCover : present).reduce<Condition | null>(
    (most, one) => (most === null || count(one) >= count(most) ? one : most),
    null,
  );
}

export interface SunEvent {
  readonly kind: 'sunrise' | 'sunset';
  readonly time: number;
}

function sunEvents({ sun }: Forecast): readonly SunEvent[] {
  return sun.flatMap(({ sunrise, sunset }) => [
    ...(sunrise === null ? [] : [{ kind: 'sunrise', time: sunrise } as const]),
    ...(sunset === null ? [] : [{ kind: 'sunset', time: sunset } as const]),
  ]);
}

/** The next sunrise or sunset; `null` when there is none within a day, as in polar regions. */
export function nextSunEvent(forecast: Forecast, now: number): SunEvent | null {
  return sunEvents(forecast).find(({ time }) => time > now && time <= now + DAY_MS) ?? null;
}

/** Whether the sun is down at this moment. */
export function isNight(forecast: Forecast, time: number): boolean {
  const date = localTime(forecast.timeZone).date(time);
  const day = forecast.sun.find((one) => one.date === date);
  if (day && day.sunrise === null && day.sunset === null) {
    // Polar day or polar night: the answer does not say which, the season does.
    // Nobody stays the night beyond the southern polar circle.
    const month = Number(date.slice(5, 7));
    return month < 4 || month > 9;
  }
  // by the events, not by the date: near the polar circle the sun sets after midnight
  const events = sunEvents(forecast);
  const next = events.find((event) => event.time > time);
  return next ? next.kind === 'sunrise' : events.at(-1)?.kind === 'sunset';
}

/** Whether most of the hour that begins then is night. */
export function isNightHour(forecast: Forecast, time: number): boolean {
  return isNight(forecast, time + HOUR_MS / 2);
}

/** Dates and times of day at the property. */
export function localTime(timeZone: string) {
  const date = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone,
  });
  const clock = new Intl.DateTimeFormat('de-DE', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  });
  return {
    /** As `2026-12-24`. */
    date: (time: number) => date.format(time),
    /** As `09:00`. */
    clock: (time: number) => clock.format(time),
    hour: (time: number) => Number(clock.format(time).slice(0, 2)),
  };
}

/** As "−5°"; "–" for what is not known. */
export function degrees(value: number | null): string {
  if (value === null) {
    return '–';
  }
  const rounded = Math.round(value);
  return `${rounded < 0 ? '−' : ''}${Math.abs(rounded)}°`;
}

/** As "75 %"; "–" for what is not known. */
export function percent(value: number | null, texts: WeatherTexts): string {
  return value === null ? '–' : texts.percent.replace('{n}', String(Math.round(value)));
}

/** As `percent`, but empty for a risk too low to name. */
export function risk(value: number | null, texts: WeatherTexts): string {
  return value !== null && value < NAMED_RISK ? '' : percent(value, texts);
}

export function conditionName(condition: Condition, night: boolean, texts: WeatherTexts): string {
  return texts[condition === 'clear' && night ? 'clear-night' : condition];
}

export function hintText(hint: Hint, timeZone: string, texts: WeatherTexts): string {
  switch (hint.kind) {
    case 'starts':
      return texts.startsAt
        .replace('{condition}', texts[hint.condition])
        .replace('{time}', timeInText(hint.time, timeZone, texts));
    case 'ends':
      return texts.dryFrom.replace('{time}', timeInText(hint.time, timeZone, texts));
    case 'continues':
      return texts.continuing.replace(
        '{condition}',
        hint.condition === 'heavy-rain' || hint.condition === 'freezing-rain'
          ? texts[`${hint.condition}-inline`]
          : texts[hint.condition],
      );
    case 'stays-dry':
      return texts.staysDry;
  }
}

/** A time within a sentence: "9 Uhr" and "19:58 Uhr", "09:00" and "19:58". */
export function timeInText(time: number, timeZone: string, texts: WeatherTexts): string {
  const clock = localTime(timeZone).clock(time);
  const [hour, minute] = clock.split(':');
  return (minute === '00' ? texts.fullHour : texts.timeOfDay)
    .replace('{time}', clock)
    .replace('{hour}', String(Number(hour)));
}
