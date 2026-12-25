import type { JumpParams } from '../../core/modules/jump';
import type { LiveSource, ModuleDefinition } from '../../core/modules/module-api';
import type { Call, Departure, Destination } from './departures';
import { TransitModuleComponent } from './transit-module.component';
import { TransitWidgetComponent } from './transit-widget.component';
import { TRANSIT_WIDGET_LIVE, type WidgetBoard } from './transit-widget';
import { TRANSIT_TEXTS, type TransitTexts } from './transit.texts';
import { fields, instant, knownZone } from './wire';

/** A stored stop; `key` is what its departures and lines go by. */
export interface TransitStop {
  readonly key: string;
  readonly name: string;
}

export interface TransitContent {
  /** At least one; the first is the default. */
  readonly stops: readonly TransitStop[];
}

export interface StopLines {
  readonly key: string;
  /** `null`: the stop has no data; empty: nothing leaves in the coming days. */
  readonly lines: readonly string[] | null;
}

export interface TransitScreen extends TransitContent {
  readonly texts: TransitTexts;
}

/** The live answer, its times as epoch ms. */
export interface Board {
  readonly serverTime: number;
  /** The box is loading the timetable. */
  readonly loading: boolean;
  /** `null`: there is nothing to show. */
  readonly asOf: number | null;
  readonly timeZone: string | null;
  /** Every stored stop, whatever the answer is narrowed to. */
  readonly stops: readonly StopLines[];
  readonly departures: readonly Departure[];
  /** Whatever the answer is narrowed to, the same. */
  readonly destinations: readonly Destination[];
}

function stop(value: unknown): TransitStop | null {
  const entry = fields(value);
  const key = entry?.['key'];
  const name = entry?.['name'];
  return typeof key === 'string' && typeof name === 'string' && name.trim() !== ''
    ? { key, name }
    : null;
}

function parse(view: unknown): TransitContent | null {
  const list = fields(view)?.['stops'];
  const stops = Array.isArray(list) ? list.map(stop) : [];
  return stops.length > 0 && !stops.includes(null) ? { stops: stops as TransitStop[] } : null;
}

function stopLines(value: unknown): StopLines | null {
  const entry = fields(value);
  const key = entry?.['key'];
  const lines = entry?.['lines'] ?? null;
  return typeof key === 'string' &&
    (lines === null || (Array.isArray(lines) && lines.every((line) => typeof line === 'string')))
    ? { key, lines: lines as string[] | null }
    : null;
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
  const from = entry['stop'];
  const scheduled = instant(entry['scheduled']);
  const expected = instant(entry['expected']);
  const way = Array.isArray(entry['stops']) ? entry['stops'].map(call) : null;
  if (
    typeof id !== 'string' ||
    typeof from !== 'string' ||
    typeof line !== 'string' ||
    typeof mode !== 'string' ||
    typeof destination !== 'string' ||
    typeof destinationStation !== 'string' ||
    typeof realtime !== 'boolean' ||
    typeof cancelled !== 'boolean' ||
    scheduled === null ||
    expected === null ||
    way === null ||
    way.includes(null)
  ) {
    return null;
  }
  return {
    id,
    stop: from,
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
    stops: way as Call[],
  };
}

function destination(value: unknown): Destination | null {
  const entry = fields(value);
  const station = entry?.['station'];
  const names = entry?.['names'];
  const lines = entry?.['lines'] ?? null;
  return typeof station === 'string' &&
    Array.isArray(names) &&
    names.length > 0 &&
    names.every((name) => typeof name === 'string') &&
    (lines === null || (Array.isArray(lines) && lines.every((line) => typeof line === 'string')))
    ? { station, names: names as string[], lines: lines as string[] | null }
    : null;
}

export const TRANSIT_LIVE: LiveSource<Board> = {
  parse(data) {
    const answer = fields(data);
    const serverTime = instant(answer?.['serverTime']);
    const served = answer?.['stops'];
    const list = answer?.['departures'];
    const ends = answer?.['destinations'];
    if (
      answer === null ||
      serverTime === null ||
      !Array.isArray(served) ||
      !Array.isArray(list) ||
      !Array.isArray(ends)
    ) {
      return null;
    }
    const given = answer['asOf'];
    const asOf = instant(given);
    const stops = served.map(stopLines);
    const departures = list.map(departure);
    const destinations = ends.map(destination);
    if (
      (given !== undefined && given !== null && asOf === null) ||
      stops.includes(null) ||
      departures.includes(null) ||
      destinations.includes(null)
    ) {
      return null;
    }
    return {
      serverTime,
      loading: answer['loading'] === true,
      asOf,
      timeZone: knownZone(answer['timeZone']),
      stops: stops as StopLines[],
      departures: departures as Departure[],
      destinations: destinations as Destination[],
    };
  },
  pending: (board) => board.loading,
  // the chosen stop may have nothing yet while another one can be chosen
  ready: (board) => board.asOf !== null || board.stops.some((stop) => stop.lines !== null),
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
  parseParams(params): JumpParams['transit'] | null {
    const { stops, line } = fields(params) ?? {};
    return Array.isArray(stops) && stops.every((stop) => typeof stop === 'string')
      ? { stops, ...(typeof line === 'string' && line !== '' && { line }) }
      : null;
  },
  widgets: {
    departures: {
      component: TransitWidgetComponent,
      height: 21.75,
      live: TRANSIT_WIDGET_LIVE,
      jumpParams: (data): JumpParams['transit'] => ({ stops: [(data as WidgetBoard).stopKey] }),
    },
  },
};
