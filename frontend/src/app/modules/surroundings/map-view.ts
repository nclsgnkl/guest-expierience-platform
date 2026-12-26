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
  const first = reachable[0]?.distance ?? 0;
  const farthest = first <= NEARBY ? NEARBY : 2 * first;
  return reachable.filter(({ distance }) => distance <= farthest).slice(0, NEAREST);
}

/** Where something lies on the map as a whole at that zoom, in rem. */
export function onMap({ lat, lon }: Position, zoom: number, rem: number): { x: number; y: number } {
  const size = (512 * 2 ** zoom) / rem;
  const north = Math.asinh(Math.tan(radians(lat))) / Math.PI;
  return { x: ((lon + 180) / 360) * size, y: ((1 - north) / 2) * size };
}

/** The other way round. */
export function fromMap(at: { x: number; y: number }, zoom: number, rem: number): Position {
  const size = (512 * 2 ** zoom) / rem;
  const north = Math.PI * (1 - (2 * at.y) / size);
  return {
    lat: (Math.atan(Math.sinh(north)) * 180) / Math.PI,
    lon: (at.x / size) * 360 - 180,
  };
}

/** Closer to the property than this, a pin would lie on its symbol however close one looks. */
const AT_HOME_KM = 0.012;
export function atHome(place: Position, home: Position): boolean {
  return kilometres(place, home) < AT_HOME_KM;
}

/** All in rem; the stylesheet draws them like this. */
const HEAD = 1.7;
/** `gap`: to its spot or to the head; `line`: of each further one. */
const NAME = { gap: 0.6, height: 1.6, line: 1.15, letter: 0.56, padding: 1.1, longest: 18 };
/** The longest line of a name in two of them. */
const WRAPPED = 11;
/** The symbol of the property, and its name below it with a little room around it. */
const HOME = { half: 2, name: { top: 2.2, bottom: 4.2 } };
interface Way {
  /** Degrees; -90 and 270 are the same. */
  readonly turn: number;
  /** From the tip to the middle of the head, in rem. */
  readonly arm: number;
}
const SHORT = 2.45;
const TURNS = [0, 45, -45, 90, -90, 135, -135, 180];
/** Tried one after the other: upright as long as there is room. The longer arms go around the property, in two rings. */
const NEAR: readonly Way[] = [SHORT, 2 * SHORT].flatMap((arm) =>
  TURNS.map((turn) => ({ turn, arm })),
);
const WAYS: readonly Way[] = [
  ...NEAR,
  ...[0, 30, -30, 60, -60, 90, -90].map((turn) => ({ turn, arm: 9 })),
];

export interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export interface Spot {
  readonly x: number;
  readonly y: number;
  /** To be shown if there is room; in lines, if it has several. */
  readonly name: string | readonly string[] | null;
  /** The size of its head, of the usual one. */
  readonly size?: number;
  /** The name before anything else. */
  readonly first?: boolean;
  /** How it stands so far: it only turns where it has to. */
  readonly kept?: Stand | null;
  /** Not even then. */
  readonly held?: boolean;
}

/** What the map itself draws there: a cluster, or a single place. */
export interface Drawn {
  readonly x: number;
  readonly y: number;
  readonly cluster: boolean;
}

/** A cluster that has to stand beside its spot, as the property would hide it there. */
export type Group = Pick<Spot, 'x' | 'y' | 'kept' | 'held'>;

interface Home {
  readonly x: number;
  readonly y: number;
  readonly name: string;
}

/** How a pin stands on its spot, and where its name goes. */
export interface Stand {
  /** Degrees. */
  readonly turn: number;
  /** The length, in rem. */
  readonly arm: number;
  /** The middle of its upper edge, from the spot, in rem; `null` without room. */
  readonly name: { readonly x: number; readonly y: number } | null;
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
/** Half the size of its disc, and of the ring in it; the stylesheet draws the groups like this. */
const DISC = 2.1;
const RING = 1.65;
const drawnSize = ({ cluster }: Drawn) => (cluster ? DISC : 1.375);
/** Tried by their length: a group stands as near to its spot as it can. */
const GROUP_WAYS: readonly Way[] = Array.from({ length: 24 * 24 }, (_, i) => ({
  turn: (i % 24) * 15 - (i % 24 > 12 ? 360 : 0),
  arm: Math.floor(i / 24 + 1) / 2,
}));

type Name = NonNullable<Spot['name']>;
const linesOf = (name: Name): readonly string[] => (typeof name === 'string' ? [name] : name);
const widthOf = (text: string) => text.length * NAME.letter + NAME.padding;
const halfWidth = (name: Name) =>
  Math.min(NAME.longest, Math.max(...linesOf(name).map(widthOf))) / 2;
const heightOf = (name: Name) => NAME.height + (linesOf(name).length - 1) * NAME.line;

/** In two lines about as long where it is too long for one, which the stylesheet cuts with "…". */
export function wrapped(name: string): { lines: readonly string[]; whole: boolean } {
  const breaks = [...name.matchAll(/ |(?<=[-/])/g)].map(({ index }) => index);
  const longer = (at: number) => Math.max(at, name.length - at);
  const [at] = breaks.sort((one, other) => longer(one) - longer(other));
  const lines =
    widthOf(name) <= WRAPPED || at === undefined
      ? [name]
      : [name.slice(0, at).trim(), name.slice(at).trim()];
  return { lines, whole: lines.every((line) => widthOf(line) <= WRAPPED) };
}

type Offset = Stand['name'] & object;
/** Of a name and the head it belongs to. */
interface Size {
  readonly half: number;
  readonly height: number;
  readonly headHalf: number;
}

/** Beside the tip, on the side the head is not. */
const atTip = (head: Offset, { height }: Size): Offset => ({
  x: 0,
  y: head.y <= 0 ? NAME.gap : -NAME.gap - height,
});
/** On the other side of the head. */
const beyond = (head: Offset, { height, headHalf }: Size): Offset => ({
  x: head.x,
  y: head.y <= 0 ? head.y - headHalf - 0.3 - height : head.y + headHalf + 0.3,
});
/** More likely to end outside of a small map. */
const beside = (head: Offset, { half, height, headHalf }: Size): Offset[] =>
  [1, -1].map((side) => ({
    x: head.x + side * (headHalf + 0.3 + half),
    y: head.y - height / 2,
  }));

/**
 * What of a stand counts at another zoom: a long arm led around something that may no
 * longer be there.
 */
export function keptAcross(stand: Stand): Stand | null {
  return stand.arm > SHORT ? null : stand;
}

/**
 * Turns pins around their tips so that they hide neither the property nor each other,
 * also at one spot, nor, if there is a way close by, what the map draws. Earlier ones
 * come first. A pin that is `first` also turns until there is room for its name, which
 * then hides neither the property nor what came before. The others go without a name
 * where there is no room at their tips. Those with a stand so far keep it if they can.
 *
 * @param groups come last and find their place among all the others
 * @returns the stands of the spots, then those of the groups
 */
export function arrange(
  spots: readonly Spot[],
  home: Home,
  drawn: readonly Drawn[] = [],
  groups: readonly Group[] = [],
): Stand[] {
  const { stands, taken } = place(spots, home, drawn, groups);
  return [...stands, ...arrangeGroups(groups, home, { spots, stands, taken, drawn })];
}

/** Whether the property hides that much of a cluster there that its number is in danger. */
export function hidden({ x, y }: { x: number; y: number }, home: Home): boolean {
  const ring = move(square(RING), x, y);
  return ofHome(home).some((box) => overlap(ring, box));
}

function arrangeGroups(
  groups: readonly Group[],
  home: Home,
  {
    spots,
    stands,
    taken,
    drawn,
  }: Pick<ReturnType<typeof place>, 'stands' | 'taken'> & {
    spots: readonly Spot[];
    drawn: readonly Drawn[];
  },
): Stand[] {
  const property = ofHome(home);
  const pins = taken.slice(property.length);
  const lines = spots.map((spot, i): [Offset, Offset] => [spot, add(spot, headOf(stands[i]!))]);
  return groups.map((group) => {
    const cost = (way: Way) => {
      const head = add(group, headOf(way));
      const disc = move(square(DISC), head.x, head.y);
      const over = (boxes: readonly Box[]) => boxes.filter((box) => overlap(disc, box)).length;
      const numbers = drawn.filter(
        (one) =>
          one.cluster &&
          (overlap(disc, move(square(NUMBER), one.x, one.y)) || toLine(one, group, head) < NUMBER),
      );
      const discs = drawn.map((one) => move(square(drawnSize(one)), one.x, one.y));
      const crossed =
        lines.filter(([from, to]) => toLine(head, from, to) < DISC).length +
        lines.filter(([, to]) => toLine(to, group, head) < HEAD).length;
      return (
        1000 * over(property) +
        100 * over(pins) +
        50 * numbers.length +
        10 * over(discs) +
        5 * crossed
      );
    };
    // on the side of the property where it is anyway
    const outwards = Math.atan2(group.x - home.x, home.y - group.y);
    const detour = ({ turn, arm }: Way) => arm - Math.cos(radians(turn) - outwards) / 4;
    const { kept = null } = group;
    const way =
      kept && (group.held || cost(kept) === 0)
        ? kept
        : GROUP_WAYS.map((way) => ({ way, total: cost(way) + detour(way) })).reduce((best, one) =>
            one.total < best.total ? one : best,
          ).way;
    const head = add(group, headOf(way));
    pins.push(move(square(DISC), head.x, head.y));
    lines.push([group, head]);
    return { turn: shortWay(way.turn, kept), arm: way.arm, name: null };
  });
}

/** The middle of a fan that has room beside the property, from the spot of the group. */
export function fanBeside(group: Offset, home: Home, count: number): Offset {
  const reach = Math.max(...fanOut(count).map(({ x, y }) => Math.hypot(x, y))) + HEAD;
  const [stand] = arrange([{ x: group.x, y: group.y, name: null, size: reach / HEAD }], home);
  return headOf(stand!);
}

/** Of the head, from the tip. */
function headOf({ turn, arm }: Way): Offset {
  return { x: arm * Math.sin(radians(turn)), y: -arm * Math.cos(radians(turn)) };
}

/** With its head there. */
export function standTo({ x, y }: Offset): Stand {
  return { turn: (Math.atan2(x, -y) * 180) / Math.PI, arm: Math.hypot(x, y), name: null };
}

export const add = (one: Offset, other: Offset): Offset => ({
  x: one.x + other.x,
  y: one.y + other.y,
});

/** From a point to the nearest one of a line. */
function toLine({ x, y }: Offset, from: Offset, to: Offset): number {
  const [across, down] = [to.x - from.x, to.y - from.y];
  const length = across * across + down * down;
  const along = length === 0 ? 0 : ((x - from.x) * across + (y - from.y) * down) / length;
  const at = Math.min(1, Math.max(0, along));
  return Math.hypot(x - from.x - at * across, y - from.y - at * down);
}

/** The same turn, from how it stood the short way round. */
function shortWay(turn: number, kept: Stand | null): number {
  return kept ? turn + 360 * Math.round((kept.turn - turn) / 360) : turn;
}

const move = ({ left, right, top, bottom }: Box, x: number, y: number): Box => ({
  left: left + x,
  right: right + x,
  top: top + y,
  bottom: bottom + y,
});
const square = (half: number): Box => ({ left: -half, right: half, top: -half, bottom: half });
const nameBox = (name: Name): Box => {
  const half = halfWidth(name);
  return { left: -half, right: half, top: 0, bottom: heightOf(name) };
};
/** Its symbol and its name. */
const ofHome = ({ x, y, name }: Home): Box[] => [
  move(square(HOME.half), x, y),
  move({ ...nameBox(name), ...HOME.name }, x, y),
];

/** With what they take of the map. */
function place(
  spots: readonly Spot[],
  home: Home,
  drawn: readonly Drawn[],
  groups: readonly Group[] = [],
): { stands: Stand[]; taken: Box[] } {
  const taken = ofHome(home);
  // whoever has to turn does not take their place; they make way for one that stands
  const standing = groups.flatMap(({ x, y, kept }) => {
    const head = kept && headOf(kept);
    return head ? [move(square(DISC), x + head.x, y + head.y)] : [];
  });
  const crowd = drawn.map((one) => move(square(drawnSize(one)), one.x, one.y));
  const free = (box: Box) => !taken.some((other) => overlap(box, other));
  const clear = (box: Box) => free(box) && !crowd.some((other) => overlap(box, other));

  const headBox = ({ x, y, size = 1 }: Spot, way: Way) => {
    const head = headOf(way);
    return move(square(HEAD * size), x + head.x, y + head.y);
  };
  const sizeOf = ({ size = 1 }: Spot, name: Name): Size => ({
    half: halfWidth(name),
    height: heightOf(name),
    headHalf: HEAD * size,
  });
  /** Where the name of a `first` one could go without hiding anything. */
  const nameSpots = (spot: Spot, way: Way, offsets: (head: Offset, size: Size) => Offset[]) => {
    const { name, x, y } = spot;
    return name === null
      ? []
      : offsets(headOf(way), sizeOf(spot, name))
          .map((at) => ({ at, box: move(nameBox(name), x + at.x, y + at.y) }))
          .filter(({ box }) => free(box) && !overlap(box, headBox(spot, way)));
  };
  const close = (head: Offset, size: Size) => [atTip(head, size), beyond(head, size)];

  const stands = spots.map((spot): Stand => {
    const strikesNumber = (way: Way) =>
      drawn.some((one) => one.cluster && toLine(one, spot, add(spot, headOf(way))) < NUMBER);
    const offGroups = (box: Box) => !standing.some((other) => overlap(box, other));
    const clearOfAll = (box: Box) => clear(box) && offGroups(box);
    const { size = 1, kept = null } = spot;
    const named = (way: Way, offsets: typeof beside = close) =>
      !spot.first ||
      spot.name === null ||
      nameSpots(spot, way, offsets).length > 0 ||
      (way === kept && nameSpots(spot, way, beside).length > 0);
    const scaled = (ways: readonly Way[]) =>
      size === 1 ? ways : ways.map(({ turn, arm }) => ({ turn, arm: arm * size }));
    const [near, all] = [NEAR, WAYS].map((ways) => [...(kept ? [kept] : []), ...scaled(ways)]) as [
      Way[],
      Way[],
    ];
    const way =
      (spot.held ? kept : null) ??
      near.find(
        (way) =>
          clear(headBox(spot, way)) &&
          (way === kept || offGroups(headBox(spot, way))) &&
          !strikesNumber(way) &&
          named(way),
      ) ??
      all.find((way) => free(headBox(spot, way)) && named(way)) ??
      all.find((way) => free(headBox(spot, way)) && named(way, beside)) ??
      all.find((way) => free(headBox(spot, way))) ??
      all[0]!;
    const names = spot.first
      ? [...nameSpots(spot, way, close), ...nameSpots(spot, way, beside)]
      : [];
    const same = names.find(({ at }) => at.x === kept?.name?.x && at.y === kept.name.y);
    const wanted = same ? [same, ...names] : names;
    const name =
      [clearOfAll, offGroups, () => true]
        .map((fits) => wanted.find(({ box }) => fits(box)))
        .find((one) => one) ?? null;
    taken.push(headBox(spot, way), ...(name ? [name.box] : []));
    return { turn: shortWay(way.turn, kept), arm: way.arm, name: name?.at ?? null };
  });
  const named = stands.map((stand, i) => {
    const { x, y, name, first } = spots[i]!;
    if (first || name === null) {
      return stand;
    }
    const at = atTip(headOf(stand), sizeOf(spots[i]!, name));
    const box = move(nameBox(name), x + at.x, y + at.y);
    if (!clear(box)) {
      return stand;
    }
    taken.push(box);
    return { ...stand, name: at };
  });
  return { stands: named, taken };
}

/** A stop of a route as the map draws it: a dot, its name as plain text beside it. All in rem. */
export const DOT = { half: 0.45, gap: 0.35, height: 1.2, letter: 0.5, longest: 15 };
/** Where the name goes from the dot. */
export type Side = 'right' | 'left' | 'below' | 'above';

function around(boxes: readonly Box[]): Box {
  return {
    left: Math.min(...boxes.map(({ left }) => left)),
    right: Math.max(...boxes.map(({ right }) => right)),
    top: Math.min(...boxes.map(({ top }) => top)),
    bottom: Math.max(...boxes.map(({ bottom }) => bottom)),
  };
}

function within(one: Box, other: Box): boolean {
  return (
    one.left >= other.left &&
    one.right <= other.right &&
    one.top >= other.top &&
    one.bottom <= other.bottom
  );
}

export interface RouteStands {
  readonly stands: Stand[];
  readonly sides: (Side | null)[];
  /** What dots, pins and their names take, without and with the property. */
  readonly whole: { alone: Box; withHome: Box };
}

/**
 * The pins of a route, and on which side of its dot each stop has room for its name;
 * `null` without any. The pins and their names come first, then the dots.
 *
 * @param seen the part of the map in view: a name at its edge would be cut off
 */
export function arrangeRoute(
  spots: readonly Spot[],
  home: Home,
  dots: readonly { readonly x: number; readonly y: number; readonly name: string | null }[],
  seen: Box | null = null,
): RouteStands {
  const { stands, taken } = place(spots, home, []);
  const circles = dots.map(({ x, y }) => move(square(DOT.half), x, y));
  // of `taken` the first two are the property and its name
  const whole = { alone: around([...taken.slice(2), ...circles]), withHome: around(taken) };
  whole.withHome = around([whole.alone, whole.withHome]);
  taken.push(...circles);
  const sides = dots.map(({ x, y, name }): Side | null => {
    const width = (name?.length ?? 0) * DOT.letter;
    if (name === null || width > DOT.longest) {
      return null;
    }
    const away = DOT.half + DOT.gap;
    const middle = {
      left: -width / 2,
      right: width / 2,
      top: -DOT.height / 2,
      bottom: DOT.height / 2,
    };
    const boxes: [Side, Box][] = [
      ['right', move(middle, away + width / 2, 0)],
      ['left', move(middle, -away - width / 2, 0)],
      ['below', move(middle, 0, away + DOT.height / 2)],
      ['above', move(middle, 0, -away - DOT.height / 2)],
    ];
    for (const [side, offset] of boxes) {
      const box = move(offset, x, y);
      if (!taken.some((other) => overlap(box, other)) && (seen === null || within(box, seen))) {
        taken.push(box);
        return side;
      }
    }
    return null;
  });
  return { stands, sides, whole };
}

/** The closest zoom, from `zoom` outwards, at which all of a route with its pins and names has room. */
export function fitting(
  whole: (zoom: number) => Box,
  room: { readonly width: number; readonly height: number },
  zoom: number,
): { zoom: number; whole: Box } {
  for (let step = 0; ; step++) {
    const box = whole(zoom);
    const [width, height] = [box.right - box.left, box.bottom - box.top];
    const over = Math.max(width / room.width, height / room.height);
    if (over <= 1 || step === 40) {
      return { zoom, whole: box };
    }
    // pins and names do not shrink with the map: too little of a step, never too much
    zoom -= Math.max(0.1, Math.log2(over) / 2);
  }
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
