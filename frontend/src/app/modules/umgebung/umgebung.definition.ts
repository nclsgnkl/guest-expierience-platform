import {
  localizedOrNull,
  type LiveSource,
  type Localized,
  type ModuleDefinition,
} from '../../core/modules/module-api';
import { parseWeek } from './opening-hours';
import {
  CATEGORIES,
  isFilter,
  isStopKind,
  type Benefit,
  type Category,
  type Extras,
  type Filter,
  type Place,
  type Position,
  type Stop,
} from './places';
import type { Route, RoutePoint } from './route';
import { UmgebungModuleComponent } from './umgebung-module.component';
import { UMGEBUNG_TEXTS, type UmgebungTexts } from './umgebung.texts';

/** The guest view: what the manager wrote. Its `version` is left out: new map data alone change nothing here. */
interface UmgebungContent<TText = Localized<string>> {
  readonly position: Position;
  /** The filters, in order. */
  readonly categories: readonly Category[];
  /** Below the notes; `null` without one. */
  readonly signature: TText | null;
  /** Names the map on the box (`ModuleFiles`); `null` without one. */
  readonly mapVersion: string | null;
  /** By the id of the place. */
  readonly extras: Readonly<Record<string, Extras<TText>>>;
}

export interface UmgebungScreen extends UmgebungContent<string> {
  readonly texts: UmgebungTexts;
}

/** The live answer. */
export interface Surroundings {
  /** Places of the map data may still come. */
  readonly loading: boolean;
  /** How old the map data are (epoch ms); `null` without any. */
  readonly loadedAt: number | null;
  readonly timeZone: string | null;
  readonly places: readonly Place[];
  /** Those of the departures, while that section is there. */
  readonly stops: readonly Stop[];
  /** Only when asked for a line of a stop; `null` when it is not known. */
  readonly route: Route | null;
}

/** What a jump, or the way back, opens the section with (`JumpParams`). */
export interface Arrival {
  readonly stops: readonly string[];
  readonly filters: readonly Filter[];
  /** Whose way is open, at a single stop. */
  readonly line: string | null;
}

type Fields = Record<string, unknown>;

function fields(value: unknown): Fields | null {
  return typeof value === 'object' && value !== null ? (value as Fields) : null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function category(value: unknown): value is Category {
  return typeof value === 'string' && Object.hasOwn(CATEGORIES, value);
}

function position(value: unknown): Position | null {
  const { lat, lon } = fields(value) ?? {};
  return typeof lat === 'number' && typeof lon === 'number' ? { lat, lon } : null;
}

function link(value: unknown): string | null {
  const url = typeof value === 'string' ? URL.parse(value) : null;
  return url?.protocol === 'https:' ? (value as string) : null;
}

function benefit(value: unknown, defaultLanguage: string): Benefit<Localized<string>> | null {
  const entry = fields(value);
  const offer = localizedOrNull(entry?.['offer'], defaultLanguage);
  const redemption = localizedOrNull(entry?.['redemption'], defaultLanguage);
  return offer && redemption ? { offer, redemption, lastDay: text(entry?.['lastDay']) } : null;
}

/** What cannot be read of them costs only itself. */
function extras(value: unknown, defaultLanguage: string): Extras<Localized<string>> {
  const entry = fields(value) ?? {};
  const images = entry['images'];
  return {
    note: localizedOrNull(entry['note'], defaultLanguage),
    images: Array.isArray(images)
      ? images.filter((id): id is number => Number.isSafeInteger(id))
      : [],
    recommended: entry['recommended'] === true,
    partner: entry['partner'] === true,
    link: link(entry['link']),
    benefit: benefit(entry['benefit'], defaultLanguage),
  };
}

function parse(view: unknown, defaultLanguage: string): UmgebungContent | null {
  const entry = fields(view);
  const where = position(entry?.['position']);
  const categories = entry?.['categories'];
  const said = fields(entry?.['extras']);
  if (where === null || !Array.isArray(categories) || said === null) {
    return null;
  }
  return {
    position: where,
    categories: categories.filter(category),
    mapVersion: text(entry?.['mapVersion']),
    signature: localizedOrNull(entry?.['signature'], defaultLanguage),
    extras: Object.fromEntries(
      Object.entries(said).map(([place, value]) => [place, extras(value, defaultLanguage)]),
    ),
  };
}

function place(value: unknown): Place | null {
  const entry = fields(value) ?? {};
  const where = position(entry);
  const name = text(entry['name']);
  const { id, category: kind, distance } = entry;
  if (
    where === null ||
    name === null ||
    typeof id !== 'string' ||
    !category(kind) ||
    typeof distance !== 'number'
  ) {
    return null;
  }
  return {
    ...where,
    id,
    name,
    category: kind,
    distance,
    address: text(entry['address']),
    phone: text(entry['phone']),
    hours: parseWeek(entry['hours']),
  };
}

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

function stop(value: unknown): Stop | null {
  const entry = fields(value) ?? {};
  const where = position(entry);
  const name = text(entry['name']);
  const { id, kind, distance, lines } = entry;
  if (where === null || name === null || typeof id !== 'string' || typeof distance !== 'number') {
    return null;
  }
  return {
    ...where,
    id,
    name,
    distance,
    kind: isStopKind(kind) ? kind : null,
    lines: strings(lines) ? lines : null,
  };
}

function routePoint(value: unknown): RoutePoint | null {
  const entry = fields(value);
  const name = text(entry?.['name']);
  return name === null ? null : { name, at: position(entry), only: text(entry?.['only']) };
}

/** Its numbers refer to places in the list, so of that nothing may be left out. */
function route(value: unknown): Route | null {
  const entry = fields(value) ?? {};
  const list = entry['points'];
  const points = Array.isArray(list) ? list.map(routePoint) : [];
  const known = (at: unknown): at is number => Number.isInteger(at) && (at as number) in points;
  const { here, legs, ends } = entry;
  if (points.includes(null) || !known(here) || !Array.isArray(legs) || !Array.isArray(ends)) {
    return null;
  }
  const located = (at: unknown): at is number => known(at) && points[at]!.at !== null;
  return {
    points: points as RoutePoint[],
    here,
    legs: legs
      .map((leg) => [fields(leg)?.['from'], fields(leg)?.['to']] as const)
      .filter((leg): leg is [number, number] => leg.every(located)),
    ends: ends.filter(known),
    varies: entry['varies'] === true,
  };
}

function knownZone(value: unknown): string | null {
  try {
    return typeof value === 'string' && new Intl.DateTimeFormat('en', { timeZone: value })
      ? value
      : null;
  } catch {
    return null;
  }
}

export const UMGEBUNG_LIVE: LiveSource<Surroundings> = {
  parse(data) {
    const answer = fields(data);
    const list = answer?.['places'];
    if (answer === null || !Array.isArray(list)) {
      return null;
    }
    const loadedAt = Date.parse(String(answer['loadedAt']));
    const stops = answer['stops']; // not in answers stored by earlier versions
    return {
      loading: answer['loading'] === true,
      loadedAt: Number.isNaN(loadedAt) ? null : loadedAt,
      timeZone: knownZone(answer['timeZone']),
      places: list.map(place).filter((entry) => entry !== null),
      stops: Array.isArray(stops) ? stops.map(stop).filter((entry) => entry !== null) : [],
      route: route(answer['route']),
    };
  },
  pending: ({ loading }) => loading,
  // the manager's own places and the stops are there before those of the map data
  ready: ({ places, stops }) => places.length + stops.length > 0,
};

export const UMGEBUNG_MODULE: ModuleDefinition<UmgebungContent, UmgebungScreen> = {
  key: 'umgebung',
  parse,
  resolve: ({ position, categories, mapVersion, signature, extras }, text) => ({
    position,
    categories,
    mapVersion,
    signature: signature && text(signature),
    extras: Object.fromEntries(
      Object.entries(extras).map(([place, { note, benefit, ...rest }]) => [
        place,
        {
          ...rest,
          note: note && text(note),
          benefit: benefit && {
            offer: text(benefit.offer),
            redemption: text(benefit.redemption),
            lastDay: benefit.lastDay,
          },
        },
      ]),
    ),
    texts: Object.fromEntries(
      Object.entries(UMGEBUNG_TEXTS).map(([key, value]) => [key, text(value)]),
    ) as UmgebungTexts,
  }),
  component: UmgebungModuleComponent,
  live: UMGEBUNG_LIVE,
  parseParams(params): Arrival | null {
    const { stops, filters, line } = fields(params) ?? {};
    return strings(stops)
      ? {
          stops,
          filters: Array.isArray(filters) ? filters.filter(isFilter) : [],
          line: text(line),
        }
      : null;
  },
};
