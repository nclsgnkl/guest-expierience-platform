import type { LiveSource, ModuleDefinition } from '../../core/modules/module-api';
import type { Call, Departure } from './departures';
import { TransitModuleComponent } from './transit-module.component';
import { TRANSIT_TEXTS, type TransitTexts } from './transit.texts';

export interface TransitContent {
  readonly stopName: string;
}

export interface TransitScreen extends TransitContent {
  readonly texts: TransitTexts;
}

/** The live answer, its times as epoch ms. */
export interface Board {
  readonly serverTime: number;
  /** `null`: there is nothing to show. */
  readonly asOf: number | null;
  readonly timeZone: string | null;
  readonly departures: readonly Departure[];
}

function parse(view: unknown): TransitContent | null {
  const stopName = (view as { stopName?: unknown } | null | undefined)?.stopName;
  return typeof stopName === 'string' && stopName.trim() !== '' ? { stopName } : null;
}

type Fields = Record<string, unknown>;

function fields(value: unknown): Fields | null {
  return typeof value === 'object' && value !== null ? (value as Fields) : null;
}

function instant(value: unknown): number | null {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? null : time;
}

function knownZone(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return value;
  } catch {
    return null; // the device's own zone will have to do
  }
}

function call(value: unknown): Call | null {
  const entry = fields(value);
  const scheduled = instant(entry?.['scheduled']);
  const time = instant(entry?.['time']);
  const name = entry?.['name'];
  const station = entry?.['station'];
  return typeof name === 'string' &&
    typeof station === 'string' &&
    scheduled !== null &&
    time !== null
    ? { name, station, scheduled, time }
    : null;
}

function departure(value: unknown): Departure | null {
  const entry = fields(value);
  if (entry === null) {
    return null;
  }
  const { id, line, mode, destination, destinationStation, realtime, cancelled, platform } = entry;
  const scheduled = instant(entry['scheduled']);
  const expected = instant(entry['expected']);
  const stops = Array.isArray(entry['stops']) ? entry['stops'].map(call) : null;
  if (
    typeof id !== 'string' ||
    typeof line !== 'string' ||
    typeof mode !== 'string' ||
    typeof destination !== 'string' ||
    typeof destinationStation !== 'string' ||
    typeof realtime !== 'boolean' ||
    typeof cancelled !== 'boolean' ||
    scheduled === null ||
    expected === null ||
    stops === null ||
    stops.includes(null)
  ) {
    return null;
  }
  return {
    id,
    line,
    mode,
    destination,
    destinationStation,
    scheduled,
    expected,
    realtime,
    cancelled,
    endsEarly: entry['endsEarly'] === true,
    platform: typeof platform === 'string' ? platform : null,
    stops: stops as Call[],
  };
}

export const TRANSIT_LIVE: LiveSource<Board> = {
  parse(data) {
    const answer = fields(data);
    const serverTime = instant(answer?.['serverTime']);
    const list = answer?.['departures'];
    if (answer === null || serverTime === null || !Array.isArray(list)) {
      return null;
    }
    const given = answer['asOf'];
    const asOf = instant(given);
    const departures = list.map(departure);
    if ((given !== undefined && given !== null && asOf === null) || departures.includes(null)) {
      return null;
    }
    return {
      serverTime,
      asOf,
      timeZone: knownZone(answer['timeZone']),
      departures: departures as Departure[],
    };
  },
  pending: (board) => board.asOf === null,
};

export const TRANSIT_MODULE: ModuleDefinition<TransitContent, TransitScreen> = {
  key: 'transit',
  parse,
  resolve: (content, text) => ({
    ...content,
    texts: Object.fromEntries(
      Object.entries(TRANSIT_TEXTS).map(([key, value]) => [key, text(value)]),
    ) as TransitTexts,
  }),
  component: TransitModuleComponent,
  live: TRANSIT_LIVE,
};
