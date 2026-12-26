import { kilometres } from './map-view';
import type { Position } from './places';

/** One stop of a line. */
export interface RoutePoint {
  readonly name: string;
  /** `null` when the timetable does not know: it is only in the list then. */
  readonly at: Position | null;
  /** The end the only direction that stops here goes to. */
  readonly only: string | null;
}

/** The way of a line in both directions, from the live data; all numbers are indexes into `points`. */
export interface Route {
  /** From end to end. A stop served twice is in it twice, and the numbers mean its first entry. */
  readonly points: readonly RoutePoint[];
  /** The guest's stop. */
  readonly here: number;
  readonly legs: readonly (readonly [from: number, to: number])[];
  /** One for a ring line. */
  readonly ends: readonly number[];
  /** Many trips go another way. */
  readonly varies: boolean;
}

/** The line whose way the guest has opened. */
export interface OpenRoute {
  readonly line: string;
  readonly state: 'ready' | 'loading' | 'unavailable';
  /** Only while `ready`. */
  readonly route: Route | null;
}

/** "Wutzlhofen – Graß"; with more than two ends which of them belong together is not known. */
export function endsOf({ points, ends }: Route): string {
  return ends.map((end) => points[end]!.name).join(ends.length === 2 ? ' – ' : ' · ');
}

/** The way ends where it begins. */
export function isRing({ ends }: Route): boolean {
  return ends.length === 1;
}

/** The other ones have no position, or are there a second time. */
export function pointsOnMap({ points, here, legs, ends }: Route): number[] {
  return [...new Set([here, ...ends, ...legs.flat()])].filter((point) => points[point]!.at);
}

/** From here on a map of both would show little of either. */
const NEAR_HOME_KM = 25;

/** Whether the first view shows the property as well. */
export function comesNear(route: Route, home: Position): boolean {
  return pointsOnMap(route).some(
    (point) => kilometres(route.points[point]!.at!, home) <= NEAR_HOME_KM,
  );
}
