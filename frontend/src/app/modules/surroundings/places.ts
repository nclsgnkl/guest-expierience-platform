import type { Week } from './opening-hours';
import { fill, type SurroundingsTexts } from './surroundings.texts';

/** Every category in the order of the filters, with its glyph and what one place of it is called. */
export const CATEGORIES = {
  restaurants: { icon: 'phosphorForkKnife', one: 'oneRestaurant' },
  cafes: { icon: 'phosphorCoffee', one: 'oneCafe' },
  bars: { icon: 'phosphorMartini', one: 'oneBar' },
  sights: { icon: 'phosphorCastleTurret', one: 'oneSight' },
  culture: { icon: 'phosphorMaskHappy', one: 'culture' },
  nature: { icon: 'phosphorPersonSimpleHike', one: 'nature' },
  swimming: { icon: 'phosphorPersonSimpleSwim', one: 'swimming' },
  winter: { icon: 'phosphorPersonSimpleSki', one: 'winter' },
  family: { icon: 'phosphorBalloon', one: 'family' },
  shopping: { icon: 'phosphorBasket', one: 'shopping' },
  health: { icon: 'phosphorFirstAid', one: 'health' },
} as const satisfies Record<string, { icon: string; one: keyof SurroundingsTexts }>;

export type Category = keyof typeof CATEGORIES;

/** What serves a stop, as the box names it. */
const STOP_ICONS = {
  train: 'phosphorTrain',
  subway: 'phosphorSubway',
  tram: 'phosphorTram',
  boat: 'phosphorBoat',
  'cable-car': 'phosphorCableCar',
  bus: 'phosphorBus',
} as const;

export type StopKind = keyof typeof STOP_ICONS;

export function isStopKind(value: unknown): value is StopKind {
  return typeof value === 'string' && Object.hasOwn(STOP_ICONS, value);
}

/** Of a stop of which that is not known. */
const NEUTRAL_ICON = 'phosphorMapPin';

type Icon =
  (typeof CATEGORIES)[Category]['icon'] | (typeof STOP_ICONS)[StopKind] | typeof NEUTRAL_ICON;

/** Every glyph that stands for a place or a stop. */
export const PLACE_ICONS: readonly Icon[] = [
  ...Object.values(CATEGORIES).map(({ icon }) => icon),
  ...Object.values(STOP_ICONS),
  NEUTRAL_ICON,
];

export interface Position {
  readonly lat: number;
  readonly lon: number;
}

/** From the live data; `null` is not known. */
export interface Place extends Position {
  readonly id: string;
  readonly name: string;
  readonly category: Category;
  /** Metres as the crow flies. */
  readonly distance: number;
  readonly address: string | null;
  readonly phone: string | null;
  readonly hours: Week | null;
}

/** A stored stop of the departures; its id is what they know it by. */
export interface Stop extends Position {
  readonly id: string;
  readonly name: string;
  readonly kind: StopKind | null;
  readonly distance: number;
  /** `null`: not known yet; empty: nothing leaves there. */
  readonly lines: readonly string[] | null;
}

export interface Benefit<TText = string> {
  readonly offer: TText;
  readonly redemption: TText;
  /** As `2026-12-31`; `null`: no end. */
  readonly lastDay: string | null;
}

/** What the manager says about a place, from the guest view. */
export interface Extras<TText = string> {
  readonly note: TText | null;
  /** Asset ids. */
  readonly images: readonly number[];
  readonly recommended: boolean;
  readonly partner: boolean;
  /** An https address. */
  readonly link: string | null;
  readonly benefit: Benefit<TText> | null;
}

/** A place or a stop, which has nothing of what is only known about places. */
export type GuestPlace = Omit<Place, 'category'> &
  Extras & {
    readonly category: Category | 'stops';
    readonly icon: Icon;
    readonly lines: Stop['lines'];
  };

const NO_EXTRAS: Extras = {
  note: null,
  images: [],
  recommended: false,
  partner: false,
  link: null,
  benefit: null,
};

/**
 * The places with what the manager says about them, and the stops: the recommended
 * ones first, each group by distance. Both come apart from each other, so either may know a
 * place the other does not (yet), and the box's order may be out of date.
 *
 * @param today as `2026-12-24`: a benefit ends after its last day
 */
export function guestPlaces(
  places: readonly Place[],
  extras: Readonly<Record<string, Extras>>,
  today: string,
  stops: readonly Stop[] = [],
): GuestPlace[] {
  return [
    ...places.map((place): GuestPlace => {
      const said = extras[place.id] ?? NO_EXTRAS;
      const over = said.benefit?.lastDay != null && said.benefit.lastDay < today;
      const benefit = over ? null : said.benefit;
      return { ...place, ...said, benefit, icon: CATEGORIES[place.category].icon, lines: null };
    }),
    ...stops.map(({ kind, ...stop }): GuestPlace => {
      const icon = kind ? STOP_ICONS[kind] : NEUTRAL_ICON;
      const unknown = { address: null, phone: null, hours: null };
      return { ...stop, ...unknown, ...NO_EXTRAS, category: 'stops', icon };
    }),
  ].sort(
    (one, other) =>
      Number(other.recommended) - Number(one.recommended) || one.distance - other.distance,
  );
}

/** What one of its kind is called. */
export function kindOf({ category }: GuestPlace, texts: SurroundingsTexts): string {
  return texts[category === 'stops' ? 'oneStop' : CATEGORIES[category].one];
}

export type Filter = 'all' | 'recommendations' | Category | 'stops';

export function isFilter(value: unknown): value is Filter {
  return (
    value === 'all' ||
    value === 'recommendations' ||
    value === 'stops' ||
    (typeof value === 'string' && Object.hasOwn(CATEGORIES, value))
  );
}

const FILTERS: readonly Filter[] = [
  'all',
  'recommendations',
  ...(Object.keys(CATEGORIES) as Category[]),
  'stops',
];

/**
 * In their order; the section opens with the first one. Left out is what has no place or
 * shows the same as "all".
 */
export function filtersOf(places: readonly GuestPlace[]): Filter[] {
  const count = (filter: Filter) => places.filter((place) => matches(place, filter)).length;
  const all = count('all');
  return FILTERS.filter((filter) => {
    const shown = count(filter);
    // the stops are no part of "all", every other filter is
    return shown > 0 && (filter === 'all' || filter === 'stops' || shown < all);
  });
}

/** What applies after a tap: categories go together, the two others stand alone. Empty is the start. */
export function choose(chosen: readonly Filter[], tapped: Filter): Filter[] {
  if (alone(tapped)) {
    return [tapped];
  }
  const others = chosen.filter((filter) => !alone(filter) && filter !== tapped);
  return chosen.includes(tapped) ? others : [...others, tapped];
}

function alone(filter: Filter): boolean {
  return filter === 'all' || filter === 'recommendations';
}

export function matches(place: GuestPlace, filter: Filter): boolean {
  switch (filter) {
    case 'all':
      return place.category !== 'stops';
    case 'recommendations':
      return place.recommended;
    default:
      return place.category === filter;
  }
}

/** For many places: a formatter is dear. */
export function distanceTexts(texts: SurroundingsTexts): (metres: number) => string {
  const whole = new Intl.NumberFormat(texts.locale, { maximumFractionDigits: 0 });
  const tenths = new Intl.NumberFormat(texts.locale, { maximumFractionDigits: 1 });
  return (metres) => {
    const tens = Math.round(metres / 10) * 10;
    if (tens < 1000) {
      return fill(texts.metres, { n: whole.format(tens) });
    }
    const format = metres < 10_000 ? tenths : whole;
    return fill(texts.kilometres, { n: format.format(metres / 1000) });
  };
}

/** Only an address with a town, like `Dorfstr. 3, 12345 Talbrunn`, is found without doubt. */
const WITH_TOWN = /,\s*\S/;
/** Encoded: more makes a code phones have trouble reading. */
const MAX_QUERY = 400;

/** What the QR code opens, and what it is called. */
export function phoneTarget(
  { name, address, lat, lon, link }: Pick<GuestPlace, 'name' | 'address' | 'lat' | 'lon' | 'link'>,
  texts: SurroundingsTexts,
): { address: string; caption: string } {
  if (link !== null) {
    const host = new URL(link).hostname.replace(/^www\./, '');
    return { address: link, caption: fill(texts.opensLink, { host }) };
  }
  // Google searches for the name alone near the phone and takes no notice of a
  // position beside it: that can be another branch, hundreds of kilometres away
  const named = encodeURIComponent(`${name}, ${address}`);
  const found = address !== null && WITH_TOWN.test(address) && named.length <= MAX_QUERY;
  const query = found ? named : encodeURIComponent(`${lat.toFixed(5)},${lon.toFixed(5)}`);
  return {
    address: `https://www.google.com/maps/search/?api=1&query=${query}`,
    caption: found ? texts.opensPlace : texts.opensPosition,
  };
}
