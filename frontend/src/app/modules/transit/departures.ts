import type { TransitTexts } from './transit.texts';

export interface Call {
  readonly name: string;
  /** Epoch ms, like every time here. */
  readonly scheduled: number;
  /** The expected arrival. */
  readonly time: number;
}

export interface Departure {
  readonly id: string;
  readonly line: string;
  readonly mode: string;
  readonly destination: string;
  readonly scheduled: number;
  readonly expected: number;
  /** Whether realtime covers this departure; without, `expected` is the timetable's. */
  readonly realtime: boolean;
  readonly cancelled: boolean;
  /** The trip ends before its planned last stop; `destination` is where. */
  readonly endsEarly: boolean;
  readonly platform: string | null;
  readonly stops: readonly Call[];
}

export const STALE_AFTER_MS = 5 * 60_000;
export const MAX_AGE_MS = 12 * 60 * 60_000;
const GONE_AFTER_MS = 30_000;

export function upcoming(departures: readonly Departure[], now: number): readonly Departure[] {
  return departures.filter((departure) => departure.expected >= now - GONE_AFTER_MS);
}

/** What the filter offers: where the listed trips end. */
export function destinations(departures: readonly Departure[]): readonly string[] {
  const names = new Set(departures.map((departure) => departure.destination));
  names.delete('');
  return [...names].sort((a, b) => a.localeCompare(b));
}

/** The trips that end at `target` or call there on the way. */
export function towards(departures: readonly Departure[], target: string): readonly Departure[] {
  return departures.filter(
    (departure) =>
      departure.destination === target || departure.stops.some((stop) => stop.name === target),
  );
}

/** Times as they are at the stop, whatever the device's own zone. */
export function stopTime(locale: string, timeZone: string | null) {
  const zone = timeZone ?? undefined;
  const clock = new Intl.DateTimeFormat('de-DE', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: zone,
  });
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: zone });
  const date = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: zone,
  });
  const dayNumber = (time: number) => Date.parse(date.format(time)) / 86_400_000;

  return {
    clock: (time: number) => clock.format(time),
    /** `null` today, else "tomorrow" or the weekday. */
    day: (time: number, now: number, tomorrow: string): string | null => {
      const ahead = dayNumber(time) - dayNumber(now);
      if (ahead <= 0) {
        return null;
      }
      return ahead === 1 ? tomorrow : weekday.format(time);
    },
  };
}

/** How a time differs from the timetable's, as far as it shows on a clock. */
export type Change = 'early' | 'late' | null;

/** A time of day ready to print, with the timetable's beside it when it no longer holds. */
export function clockTime(
  scheduled: number,
  expected: number,
  format: ReturnType<typeof stopTime>,
) {
  const planned = format.clock(scheduled);
  const time = format.clock(expected);
  const change: Change = planned === time ? null : expected < scheduled ? 'early' : 'late';
  return { time, planned: change && planned, change };
}

/** One row of the board, ready to print. */
export interface Row {
  readonly id: string;
  readonly line: string;
  readonly destination: string;
  /** Mode of transport and platform. */
  readonly meta: string;
  /** Under a filter, when the trip gets there. */
  readonly arrival: {
    readonly text: string;
    readonly planned: string | null;
    change: Change;
  } | null;
  /** The countdown, the time of day, or "cancelled". */
  readonly time: string;
  readonly day: string | null;
  /** The timetable time, to be struck through: it no longer holds. */
  readonly planned: string | null;
  /** The time it leaves, where `time` is a countdown. */
  readonly clock: string | null;
  readonly change: Change;
  /** Realtime says it leaves as planned; never claimed without. */
  readonly onTime: boolean;
  readonly cancelled: boolean;
}

const MODES: Readonly<Record<string, keyof TransitTexts>> = {
  BUS: 'bus',
  COACH: 'coach',
  TRAM: 'tram',
  SUBWAY: 'subway',
  METRO: 'subway',
  SUBURBAN: 'suburban',
  REGIONAL_RAIL: 'regional',
  REGIONAL_FAST_RAIL: 'regional',
  HIGHSPEED_RAIL: 'longDistance',
  LONG_DISTANCE: 'longDistance',
  NIGHT_RAIL: 'longDistance',
  RAIL: 'train',
  FERRY: 'ferry',
  CABLE_CAR: 'cableCar',
  FUNICULAR: 'cableCar',
  AERIAL_LIFT: 'cableCar',
  ODM: 'onDemand',
};

/** Modes that stop at a "Gleis" rather than a "Steig". */
const ON_RAILS = new Set(['subway', 'tram', 'suburban', 'regional', 'longDistance', 'train']);

export function toRow(
  departure: Departure,
  now: number,
  format: ReturnType<typeof stopTime>,
  texts: TransitTexts,
  /** The chosen destination. */
  sought: string | null = null,
  /** The answer is old: what it says to be on time may no longer be. */
  stale = false,
): Row {
  const { id, line, destination, scheduled, expected, realtime, cancelled, platform, stops } =
    departure;
  const call = cancelled ? undefined : stops.find((stop) => stop.name === sought);
  const arrival = call && clockTime(call.scheduled, call.time, format);
  const mode = MODES[departure.mode];
  const at = platform && `${texts[mode && ON_RAILS.has(mode) ? 'track' : 'bay']} ${platform}`;
  const { time: actual, change } = clockTime(scheduled, expected, format);
  // whole minutes left, rounded down: never more time than there is
  const minutes = Math.floor((expected - now) / 60_000);
  const soon = minutes < 60;
  const countdown = minutes < 1 ? texts.now : texts.inMinutes.replace('{n}', String(minutes));
  return {
    id,
    line,
    destination,
    meta: [mode && texts[mode], at, departure.endsEarly && texts.endsEarly]
      .filter(Boolean)
      .join(' · '),
    arrival: arrival
      ? {
          text: texts.arrival.replace('{time}', arrival.time),
          planned: arrival.planned,
          change: arrival.change,
        }
      : null,
    time: cancelled ? texts.cancelled : soon ? countdown : actual,
    day:
      soon && !cancelled ? null : format.day(cancelled ? scheduled : expected, now, texts.tomorrow),
    planned: cancelled || change ? format.clock(scheduled) : null,
    clock: !cancelled && soon ? actual : null,
    change: cancelled ? null : change,
    onTime: !cancelled && !change && realtime && !stale,
    cancelled,
  };
}
