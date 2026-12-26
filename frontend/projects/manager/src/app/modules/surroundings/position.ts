import { Coordinates, coordinatesOf } from '../../core/modules/module-api';
import { CITIES, City } from './cities';

/** What somebody pasted. A map link without an exact place only says what its middle shows. */
export type PositionRead =
  | { readonly at: Coordinates; readonly isMiddle: boolean }
  | 'none'
  | 'short-link'
  | 'link-without'
  | 'unreadable';

const NUMBER = String.raw`(-?\d{1,3}(?:\.\d+)?)`;
const LINK = /\b(?:https?:\/\/|geo:|(?:[\w-]+\.)+[a-z]{2,}\/)[^\s"<>]*/i;
/** They only lead to the real address, which nobody can know without asking the internet. */
const SHORT_LINK =
  /^(?:https?:\/\/)?(?:maps\.app\.goo\.gl|goo\.gl|g\.co|maps\.apple|(?:www\.)?(?:osm\.org|openstreetmap\.org)\/go)\//i;
const EXACT = ['coordinate', 'query', 'q', 'll', 'destination', 'daddr'];
const MIDDLE = ['center', 'sll'];

/** Of coordinates or of a link of Google Maps, Apple Maps or OpenStreetMap; asks nobody. */
export function positionOf(text: string): PositionRead {
  if (!text.trim()) {
    return 'none';
  }
  const at = coordinatesOf(text);
  if (at) {
    return { at, isMiddle: false };
  }
  // apps share a link together with the name of the place
  const link = LINK.exec(text)?.[0];
  if (!link) {
    return 'unreadable';
  }
  const readable = decoded(link);
  const parameters = new URLSearchParams(/\?([^#]*)/.exec(link)?.[1] ?? '');
  const exact =
    pair(new RegExp(`!3d${NUMBER}!4d${NUMBER}`), readable) ??
    coordinatesOf(`${parameters.get('mlat')}, ${parameters.get('mlon')}`) ??
    ofParameters(parameters, EXACT) ??
    pair(new RegExp(`^geo:${NUMBER},${NUMBER}`, 'i'), readable) ??
    coordinatesOf(/\/maps\/(?:place|search)\/([^/@?]+)/.exec(readable)?.[1] ?? '');
  if (exact) {
    return { at: exact, isMiddle: false };
  }
  const embedded = pair(new RegExp(`!2d${NUMBER}!3d${NUMBER}`), readable);
  const middle =
    pair(new RegExp(`/@${NUMBER},${NUMBER}`), readable) ??
    pair(new RegExp(`#map=[\\d.]+/${NUMBER}/${NUMBER}`), readable) ??
    (embedded && coordinatesOf(`${embedded.lon}, ${embedded.lat}`)) ??
    ofParameters(parameters, MIDDLE);
  if (middle) {
    return { at: middle, isMiddle: true };
  }
  return SHORT_LINK.test(link) ? 'short-link' : 'link-without';
}

function decoded(link: string): string {
  try {
    return decodeURIComponent(link).replace(/\+/g, ' ');
  } catch {
    return link;
  }
}

function pair(pattern: RegExp, link: string): Coordinates | undefined {
  const [, first, second] = pattern.exec(link) ?? [];
  return first && second ? coordinatesOf(`${first}, ${second}`) : undefined;
}

function ofParameters(
  parameters: URLSearchParams,
  names: readonly string[],
): Coordinates | undefined {
  return names
    .map((name) => (parameters.get(name) ?? '').replace(/^loc:/i, '').replace(/\(.*$/, ''))
    .map(coordinatesOf)
    .find((at) => at);
}

/** As the field shows what is stored. */
export function positionText({ lat, lon }: Coordinates): string {
  return `${lat}, ${lon}`;
}

/** Undefined as long as there is nothing that can be read. */
export function coordinatesIn(text: string): Coordinates | undefined {
  const read = positionOf(text);
  return typeof read === 'object' ? read.at : undefined;
}

const EARTH_METRES = 6_371_000;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** As the crow flies, like the box counts it. */
export function metresBetween(from: Coordinates, to: Coordinates): number {
  const half =
    Math.sin(radians(from.lat - to.lat) / 2) ** 2 +
    Math.cos(radians(from.lat)) *
      Math.cos(radians(to.lat)) *
      Math.sin(radians(from.lon - to.lon) / 2) ** 2;
  return 2 * EARTH_METRES * Math.asin(Math.sqrt(Math.min(1, half)));
}

export type Direction = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';
const DIRECTIONS: readonly Direction[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];

export interface NearestCity {
  readonly city: City;
  readonly metres: number;
  /** Where the position is, seen from the city. */
  readonly direction: Direction;
}

export function nearestCity(at: Coordinates): NearestCity {
  const { city, metres } = CITIES.map((city) => ({ city, metres: metresBetween(city, at) })).reduce(
    (nearest, other) => (other.metres < nearest.metres ? other : nearest),
  );
  const east = radians(at.lon - city.lon);
  const angle = Math.atan2(
    Math.sin(east) * Math.cos(radians(at.lat)),
    Math.cos(radians(city.lat)) * Math.sin(radians(at.lat)) -
      Math.sin(radians(city.lat)) * Math.cos(radians(at.lat)) * Math.cos(east),
  );
  const eighth = Math.round(angle / (Math.PI / 4));
  return { city, metres, direction: DIRECTIONS[(eighth + 8) % 8]! };
}

/** No larger city within it: worth a second look. */
export const FAR_METRES = 150_000;

/** The same numbers the other way round, when that makes more sense. */
export function turned(at: Coordinates): Coordinates | undefined {
  if (Math.abs(at.lon) > 90 || nearestCity(at).metres <= FAR_METRES) {
    return undefined;
  }
  const other = { lat: at.lon, lon: at.lat };
  return nearestCity(other).metres <= FAR_METRES ? other : undefined;
}

/** Whether both have the same map: the box loads the surroundings of a tenth of a degree. */
export function haveOneMap(one: Coordinates, other: Coordinates): boolean {
  const tenth = (degrees: number) => Math.round(degrees * 10);
  return tenth(one.lat) === tenth(other.lat) && tenth(one.lon) === tenth(other.lon);
}
