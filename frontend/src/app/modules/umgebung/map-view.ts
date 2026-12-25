import type { GuestPlace, Position } from './places';

/**
 * How far the map goes from the property, and how close it may be looked at there. The
 * box loads more than this, as it rounds the centre (`MapArea`): these are the
 * distances it always has.
 */
const DETAILED_KM = 25;
const COARSE_KM = 50;
export const OVERVIEW_KM = 250;
/** Below 18, up to where places at one spot stay one cluster: see `CLUSTERED_TO`. */
export const CLOSEST = 17.9;
const CLOSEST_COARSE = 15;
const CLOSEST_OVERVIEW = 10;
/** Clusters never break up by themselves at the closest zoom, so that none lies under another. */
export const CLUSTERED_TO = 17;

/** The first view takes in this many places, and what lies this near in any case, in metres. */
const NEAREST = 20;
const NEARBY = 1000;

const EARTH_KM = 6371;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** As the crow flies. */
export function kilometres(one: Position, other: Position): number {
  const north = Math.sin(radians(other.lat - one.lat) / 2);
  const east = Math.sin(radians(other.lon - one.lon) / 2);
  const half =
    north * north + Math.cos(radians(one.lat)) * Math.cos(radians(other.lat)) * east * east;
  return 2 * EARTH_KM * Math.asin(Math.sqrt(Math.min(1, half)));
}

/** From `high` down to `low` over the last kilometres of a ring, so that nothing jumps at its edge. */
function falling(km: number, edge: number, over: number, high: number, low: number): number {
  return high - (high - low) * Math.min(1, Math.max(0, (km - edge + over) / over));
}

/** The closest zoom the map is good for that far from the property. */
export function closestZoom(km: number): number {
  return km <= DETAILED_KM
    ? falling(km, DETAILED_KM, 2, CLOSEST, CLOSEST_COARSE)
    : falling(km, COARSE_KM, 5, CLOSEST_COARSE, CLOSEST_OVERVIEW);
}

/**
 * What the first view shows besides the property: what is near, and without anything
 * near the nearest place and those up to twice as far. A single one far away would
 * otherwise push all the others together on the property.
 */
export function nearest(places: readonly GuestPlace[]): GuestPlace[] {
  const reachable = places
    .filter(({ distance }) => distance <= DETAILED_KM * 1000)
    .sort((one, other) => one.distance - other.distance);
  const farthest = Math.max(NEARBY, 2 * (reachable[0]?.distance ?? 0));
  return reachable.filter(({ distance }) => distance <= farthest).slice(0, NEAREST);
}

/** Where something lies on the map as a whole at that zoom, in rem. */
export function onMap({ lat, lon }: Position, zoom: number, rem: number): { x: number; y: number } {
  const size = (512 * 2 ** zoom) / rem;
  const north = Math.asinh(Math.tan(radians(lat))) / Math.PI;
  return { x: ((lon + 180) / 360) * size, y: ((1 - north) / 2) * size };
}

/** Closer to the property than this, a pin would lie on its symbol however close one looks. */
const AT_HOME_KM = 0.012;
export function atHome(place: Position, home: Position): boolean {
  return kilometres(place, home) < AT_HOME_KM;
}

/** All in rem; the stylesheet draws them like this. */
const HEAD = 1.7;
const NAME = { from: 0.5, height: 1.6, letter: 0.56, padding: 1.1, longest: 18 };
/** The symbol of the property and its name. */
const HOME = [
  { left: -2, right: 2, top: -2, bottom: 2 },
  { left: -4.2, right: 4.2, top: 2.2, bottom: 4 },
];
interface Way {
  /** Degrees. */
  readonly turn: number;
  /** From the tip to the middle of the head, in rem. */
  readonly arm: number;
}
const TURNS = [0, 45, -45, 90, -90, 135, -135, 180];
/** Tried one after the other: upright as long as there is room. The longer arms go around the property, in two rings. */
const NEAR: readonly Way[] = [2.45, 4.9].flatMap((arm) => TURNS.map((turn) => ({ turn, arm })));
const WAYS: readonly Way[] = [
  ...NEAR,
  ...[0, 30, -30, 60, -60, 90, -90].map((turn) => ({ turn, arm: 9 })),
];

interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export interface Spot {
  readonly x: number;
  readonly y: number;
  /** To be shown if there is room. */
  readonly name: string | null;
  /** The name before anything else. */
  readonly first?: boolean;
}

/** What the map itself draws there: a cluster, or a single place. */
export interface Drawn {
  readonly x: number;
  readonly y: number;
  readonly cluster: boolean;
}

/** How a pin stands on its spot, and whether its name has room below or above that. */
export interface Stand {
  /** Degrees. */
  readonly turn: number;
  /** The length, in rem. */
  readonly arm: number;
  readonly name: 'below' | 'above' | null;
}

function overlap(one: Box, other: Box): boolean {
  return (
    one.left < other.right &&
    other.left < one.right &&
    one.top < other.bottom &&
    other.top < one.bottom
  );
}

/** Half the size of a cluster's number, in rem. */
const NUMBER = 0.8;
/** Half the size of its disc, in rem. */
const drawnSize = ({ cluster }: Drawn) => (cluster ? 2.1 : 1.375);

/**
 * Turns pins around their tips so that they hide neither the property nor each other,
 * also at one spot, nor, if there is a way close by, what the map draws, and leaves out
 * names without room. Earlier ones come first.
 */
export function arrange(
  spots: readonly Spot[],
  home: { x: number; y: number },
  drawn: readonly Drawn[] = [],
): Stand[] {
  const move = ({ left, right, top, bottom }: Box, x: number, y: number): Box => ({
    left: left + x,
    right: right + x,
    top: top + y,
    bottom: bottom + y,
  });
  const taken = HOME.map((box) => move(box, home.x, home.y));
  const crowd = drawn.map((one) => {
    const half = drawnSize(one);
    return move({ left: -half, right: half, top: -half, bottom: half }, one.x, one.y);
  });
  const free = (box: Box) => !taken.some((other) => overlap(box, other));
  const clear = (box: Box) => free(box) && !crowd.some((other) => overlap(box, other));
  const head = { left: -HEAD, right: HEAD, top: -HEAD, bottom: HEAD };

  const naming = ({ x, y, name, first }: Spot, turn: number): Stand['name'] => {
    if (name === null) {
      return null;
    }
    const half = Math.min(NAME.longest, name.length * NAME.letter + NAME.padding) / 2;
    const above = Math.abs(turn) > 90;
    const top = above ? -NAME.from - NAME.height : NAME.from;
    const box = move({ left: -half, right: half, top, bottom: top + NAME.height }, x, y);
    if (!first && !clear(box)) {
      return null;
    }
    taken.push(box);
    return above ? 'above' : 'below';
  };

  const stands = spots.map((spot): Stand => {
    const along = (turn: number, far: number) =>
      [spot.x + far * Math.sin(radians(turn)), spot.y - far * Math.cos(radians(turn))] as const;
    const at = ({ turn, arm }: Way) => move(head, ...along(turn, arm));
    const strikesNumber = ({ turn, arm }: Way) =>
      drawn.some(({ x, y, cluster }) => {
        for (let far = 0; cluster && far < arm; far += NUMBER / 2) {
          const [lineX, lineY] = along(turn, far);
          if (Math.hypot(lineX - x, lineY - y) < NUMBER) {
            return true;
          }
        }
        return false;
      });
    const way =
      NEAR.find((way) => clear(at(way)) && !strikesNumber(way)) ??
      WAYS.find((way) => free(at(way))) ??
      WAYS[0]!;
    taken.push(at(way));
    return { ...way, name: spot.first ? naming(spot, way.turn) : null };
  });
  return stands.map((stand, i) =>
    spots[i]!.first ? stand : { ...stand, name: naming(spots[i]!, stand.turn) },
  );
}

/** From one place of a fan to the next, in rem. */
const FAN_GAP = 3.25;

/** Where the places of a cluster go that no zoom breaks up: in rings around it, in rem. */
export function fanOut(count: number): { x: number; y: number }[] {
  const spots: { x: number; y: number }[] = [];
  let radius = Math.max(1.7, (Math.min(count, 8) * FAN_GAP) / (2 * Math.PI));
  while (spots.length < count) {
    const room = Math.max(3, Math.floor((2 * Math.PI * radius) / FAN_GAP + 1e-6));
    const here = Math.min(room, count - spots.length);
    for (let i = 0; i < here; i++) {
      const angle = (i / here) * 2 * Math.PI - Math.PI / 2;
      spots.push({ x: radius * Math.cos(angle), y: radius * Math.sin(angle) });
    }
    radius += FAN_GAP;
  }
  return spots;
}
