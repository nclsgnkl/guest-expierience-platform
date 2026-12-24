import type { LiveSource } from '../../core/modules/module-api';
import { fields, instant, knownZone } from './wire';

/** The next departures of one stop, by the timetable only; times as epoch ms. */
export interface WidgetBoard {
  readonly serverTime: number;
  readonly stop: string;
  readonly stopKey: string;
  readonly timeZone: string | null;
  /** `null`: the stop has no data; empty: none in the coming days. */
  readonly departures: readonly WidgetDeparture[] | null;
  /** Without data: the box is loading the timetable. */
  readonly loading: boolean;
}

export interface WidgetDeparture {
  readonly line: string;
  readonly destination: string;
  readonly scheduled: number;
}

function departure(value: unknown): WidgetDeparture | null {
  const entry = fields(value);
  const line = entry?.['line'];
  const destination = entry?.['destination'];
  const scheduled = instant(entry?.['scheduled']);
  return typeof line === 'string' && typeof destination === 'string' && scheduled !== null
    ? { line, destination, scheduled }
    : null;
}

export const TRANSIT_WIDGET_LIVE: LiveSource<WidgetBoard> = {
  parse(data) {
    const answer = fields(data);
    const serverTime = instant(answer?.['serverTime']);
    const stop = answer?.['stop'];
    const stopKey = answer?.['stopKey'];
    const list = answer?.['departures'] ?? null;
    if (
      answer === null ||
      serverTime === null ||
      typeof stop !== 'string' ||
      typeof stopKey !== 'string' ||
      (list !== null && !Array.isArray(list))
    ) {
      return null;
    }
    const departures = list && list.map(departure);
    if (departures?.includes(null)) {
      return null;
    }
    return {
      serverTime,
      stop,
      stopKey,
      timeZone: knownZone(answer['timeZone']),
      departures: departures as WidgetDeparture[] | null,
      loading: answer['loading'] === true,
    };
  },
  pending: (board) => board.departures === null && board.loading,
  ready: (board) => board.departures !== null,
};
