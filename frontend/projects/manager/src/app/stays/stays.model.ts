import { RoomDto, StayDto, StayStatus } from '@gxp/api-client';

import { Visit, isHere, visitOf } from '../core/stays/visit';
import {
  Day,
  addDays,
  dayFrom,
  daysBetween,
  daysInMonth,
  mondayOf,
  partsOf,
} from '../core/time/days';
import type { HouseTime } from '../core/time/house-time';

/** In the order of the list: first what somebody has to do something about today. */
const STATES = ['leavesToday', 'comesToday', 'here', 'planned', 'past', 'cancelled'] as const;
export type StayState = (typeof STATES)[number];

export interface StayEntry extends Visit {
  readonly room: string;
  readonly state: StayState;
}

export interface StayList {
  /** Who is here or will come. */
  readonly current: readonly StayEntry[];
  /** Over or cancelled, the latest first. */
  readonly past: readonly StayEntry[];
}

export function stayListOf(
  rooms: readonly RoomDto[],
  stays: readonly StayDto[],
  now: Date,
  time: HouseTime,
): StayList {
  const entries = stays.map((stay): StayEntry => {
    const visit = visitOf(stay);
    return {
      ...visit,
      room: rooms.find((room) => room.id === visit.roomId)?.displayName ?? '',
      state: stay.status === StayStatus.Cancelled ? 'cancelled' : stateOf(visit, now, time),
    };
  });
  const isOver = ({ state }: StayEntry) => state === 'past' || state === 'cancelled';
  return {
    current: entries
      .filter((entry) => !isOver(entry))
      .sort(
        (a, b) =>
          STATES.indexOf(a.state) - STATES.indexOf(b.state) || a.from.getTime() - b.from.getTime(),
      ),
    past: entries.filter(isOver).sort((a, b) => b.from.getTime() - a.from.getTime()),
  };
}

function stateOf(visit: Visit, now: Date, time: HouseTime): StayState {
  const isToday = (at: Date | undefined) => !!at && time.day(at) === time.day(now);
  if (isHere(visit, now)) {
    return isToday(visit.until) ? 'leavesToday' : 'here';
  }
  if (visit.from > now) {
    return isToday(visit.from) ? 'comesToday' : 'planned';
  }
  return 'past';
}

export type Span = 'weeks' | 'month';

/** The days that the timeline shows. */
export interface Period {
  readonly start: Day;
  readonly days: number;
}

export function periodAround(day: Day, span: Span): Period {
  if (span === 'weeks') {
    return { start: mondayOf(day), days: 14 };
  }
  const { year, month } = partsOf(day);
  return { start: dayFrom(year, month, 1), days: daysInMonth(year, month) };
}

/** A day in the period right after this one, or right before it. */
export function dayInNext({ start, days }: Period, direction: 1 | -1, span: Span): Day {
  if (direction === 1) {
    return addDays(start, days);
  }
  // the month before may be shorter or longer
  return addDays(start, span === 'month' ? -1 : -days);
}

export interface Bar {
  readonly entry: StayEntry;
  /** From the left edge of the timeline, both in percent of its width. */
  readonly left: number;
  readonly width: number;
}

/**
 * The stays of a room as bars. They go by the clock at the property, so that noon is in the middle
 * of the column also on the days that have 23 or 25 hours.
 */
export function barsOf(
  roomId: number,
  entries: readonly StayEntry[],
  { start, days }: Period,
  time: HouseTime,
): Bar[] {
  const position = (at: Date) => {
    const [hours, minutes] = time.time(at).split(':').map(Number);
    const inDays = daysBetween(start, time.day(at)) + (hours! * 60 + minutes!) / (24 * 60);
    return (Math.min(days, Math.max(0, inDays)) / days) * 100;
  };
  return entries
    .filter((entry) => entry.roomId === roomId && entry.state !== 'cancelled')
    .map((entry) => {
      const left = position(entry.from);
      return { entry, left, width: (entry.until ? position(entry.until) : 100) - left };
    })
    .filter(({ width }) => width > 0)
    .sort((a, b) => a.left - b.left);
}
