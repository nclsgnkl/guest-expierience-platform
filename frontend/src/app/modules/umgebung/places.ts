import type { Week } from './opening-hours';
import { fill, type UmgebungTexts } from './umgebung.texts';

/** Every category the box knows, with its glyph and what one place of it is called. */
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
} as const satisfies Record<string, { icon: string; one: keyof UmgebungTexts }>;

export type Category = keyof typeof CATEGORIES;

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

export type GuestPlace = Place & Extras;

const NO_EXTRAS: Extras = {
  note: null,
  images: [],
  recommended: false,
  partner: false,
  link: null,
  benefit: null,
};

/**
 * The places with what the manager says about them, the recommended ones first,
 * each group by distance. Both come apart from each other, so either may know a
 * place the other does not (yet), and the box's order may be out of date.
 *
 * @param today as `2026-12-24`: a benefit ends after its last day
 */
export function guestPlaces(
  places: readonly Place[],
  extras: Readonly<Record<string, Extras>>,
  today: string,
): GuestPlace[] {
  return places
    .map((place) => {
      const said = extras[place.id] ?? NO_EXTRAS;
      const over = said.benefit?.lastDay != null && said.benefit.lastDay < today;
      return { ...place, ...said, benefit: over ? null : said.benefit };
    })
    .sort(
      (one, other) =>
        Number(other.recommended) - Number(one.recommended) || one.distance - other.distance,
    );
}

export type Filter = 'all' | 'recommendations' | Category;

/** In their order. A filter without a place is left out: it would lead nowhere. */
export function filtersOf(
  places: readonly GuestPlace[],
  categories: readonly Category[],
): Filter[] {
  const present = new Set(places.map(({ category }) => category));
  return [
    ...(places.some(({ recommended }) => recommended) ? (['recommendations'] as const) : []),
    'all',
    ...categories.filter((category) => present.has(category)),
  ];
}

/** Where the section opens. */
export function startOf(available: readonly Filter[]): Filter {
  return available.includes('recommendations') ? 'recommendations' : 'all';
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
  return (
    filter === 'all' ||
    (filter === 'recommendations' ? place.recommended : place.category === filter)
  );
}

/** For many places: a formatter is dear. */
export function distanceTexts(texts: UmgebungTexts): (metres: number) => string {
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
  { name, address, lat, lon, link }: GuestPlace,
  texts: UmgebungTexts,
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
