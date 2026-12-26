import {
  SurroundingsAdoptedPlaceDto,
  SurroundingsExtrasDto,
  SurroundingsMapPlaceDto,
  SurroundingsOwnPlaceDto,
} from '@gxp/api-client';

import {
  Coordinates,
  Day,
  LanguageCode,
  LocalizedText,
  PLACEHOLDERS,
  Problems,
  PropertyDto,
  TEXT_LANGUAGES,
  TextService,
  incompleteLanguages,
  localized,
  textProblems,
  written,
} from '../../core/modules/module-api';
import { coordinatesIn, positionText } from './position';
import type { SurroundingsText } from './surroundings.texts';

export type Category = SurroundingsMapPlaceDto.CategoryEnum;
/** In the order guests know them. */
export const CATEGORIES: readonly Category[] = Object.values(SurroundingsMapPlaceDto.CategoryEnum);

/** As the box takes them. */
export const MAX_PLACES = 100;
export const MAX_IMAGES = 5;
export const MAX_NOTE = 500;
export const MAX_OFFER = 60;
export const MAX_REDEMPTION = 120;
export const MAX_NAME = 150;
export const MAX_ADDRESS = 200;
const MAX_LINK = 500;
const PHONE = /^\+?[0-9][0-9 ()/.-]{3,38}[0-9]$/;

/** What an own place says about itself, as it is typed. */
export interface OwnFacts {
  name: string;
  category: Category | null;
  position: string;
  address: string;
  phone: string;
}

/** A place that guests get, while somebody edits it. */
export interface Place {
  /** For the box as well: of an adopted place the one in the map data, of an own one its id. */
  readonly key: string;
  /** Null for an adopted place: what it is comes from the map data. */
  readonly own: OwnFacts | null;
  readonly note: LocalizedText;
  readonly images: number[];
  readonly recommended: boolean;
  readonly partner: boolean;
  readonly link: string;
  readonly offer: LocalizedText;
  readonly redemption: LocalizedText;
  readonly lastDay: Day | null;
}

/** What there is to say about a place, whoever knows it; without a name nobody does. */
export interface Facts {
  readonly name?: string;
  readonly category?: Category;
  readonly at?: Coordinates;
  readonly address?: string;
  readonly phone?: string;
  /** The newest map data lack it. */
  readonly gone: boolean;
}

export type TextField = 'note' | 'offer' | 'redemption';
export type PlaceField =
  keyof OwnFacts | 'images' | 'link' | 'lastDay' | `${TextField}.${LanguageCode}`;

/** In the order of the panel. */
export const PLACE_FIELDS: readonly PlaceField[] = [
  'name',
  'category',
  'position',
  'address',
  'phone',
  ...TEXT_LANGUAGES.map((language) => `note.${language}` as const),
  'images',
  'link',
  ...TEXT_LANGUAGES.map((language) => `offer.${language}` as const),
  ...TEXT_LANGUAGES.map((language) => `redemption.${language}` as const),
  'lastDay',
];

export function adoptedPlace({ place, extras }: SurroundingsAdoptedPlaceDto): Place {
  return { key: place, own: null, ...extrasOf(extras) };
}

export function ownPlace({
  id,
  name,
  category,
  lat,
  lon,
  ...rest
}: SurroundingsOwnPlaceDto): Place {
  return {
    key: id!,
    own: {
      name,
      category,
      position: positionText({ lat, lon }),
      address: rest.address ?? '',
      phone: rest.phone ?? '',
    },
    ...extrasOf(rest.extras),
  };
}

/** Its key is made here, so that saving again after a lost answer adds it only once. */
export function newPlace(): Place {
  return {
    key: `own/${crypto.randomUUID()}`,
    own: { name: '', category: null, position: '', address: '', phone: '' },
    ...extrasOf(undefined),
  };
}

function extrasOf(extras: SurroundingsExtrasDto | undefined): Omit<Place, 'key' | 'own'> {
  return {
    note: localized(extras?.note),
    images: extras?.images ?? [],
    recommended: extras?.recommended ?? false,
    partner: extras?.partner ?? false,
    link: extras?.link ?? '',
    offer: localized(extras?.benefit?.offer),
    redemption: localized(extras?.benefit?.redemption),
    lastDay: extras?.benefit?.lastDay ?? null,
  };
}

/** @param places without problems */
export function contentOfPlaces(places: readonly Place[]): {
  adoptedPlaces: SurroundingsAdoptedPlaceDto[];
  ownPlaces: SurroundingsOwnPlaceDto[];
} {
  return {
    adoptedPlaces: places
      .filter(({ own }) => !own)
      .map((place) => ({ place: place.key, extras: contentOfExtras(place) })),
    ownPlaces: places.flatMap(({ key, own, ...place }) =>
      own
        ? [
            {
              id: key,
              name: own.name.trim(),
              category: own.category!,
              ...coordinatesIn(own.position)!,
              address: own.address.trim() || null,
              phone: own.phone.trim() || null,
              extras: contentOfExtras(place),
            },
          ]
        : [],
    ),
  };
}

function contentOfExtras(place: Omit<Place, 'key' | 'own'>): SurroundingsExtrasDto {
  return {
    note: written(place.note),
    images: place.images,
    recommended: place.recommended,
    partner: place.partner,
    link: linkOf(place.link) || null,
    ...(hasBenefit(place) && {
      benefit: {
        offer: written(place.offer),
        redemption: written(place.redemption),
        lastDay: place.lastDay,
      },
    }),
  };
}

export function hasBenefit({
  offer,
  redemption,
  lastDay,
}: Pick<Place, 'offer' | 'redemption' | 'lastDay'>): boolean {
  return (
    !!lastDay ||
    [offer, redemption].some((text) => TEXT_LANGUAGES.some((language) => text[language].trim()))
  );
}

/** As it is typed, completed and without the characters that an address must not contain. */
export function linkOf(text: string): string {
  const link = text.trim();
  return (/^[\p{L}\d-]+(\.[\p{L}\d-]+)+([/?#]|$)/u.test(link) ? `https://${link}` : link).replace(
    /[\s|[\]{}^`\\"<>]/g,
    encodeURIComponent,
  );
}

function linkProblem(text: string): SurroundingsText | undefined {
  const link = linkOf(text);
  if (!link) {
    return undefined;
  }
  if (link.length > MAX_LINK) {
    return 'linkLong';
  }
  if (/^http:/i.test(link)) {
    return 'linkHttp';
  }
  const url = URL.canParse(link) ? new URL(link) : undefined;
  return /^https:\/\/[^/?#]/i.test(link) && url?.hostname && !url.username && !url.password
    ? undefined
    : 'linkWrong';
}

/** What the box would refuse. */
export function placeProblems(
  place: Place,
  { mainLanguage }: PropertyDto,
  t: (key: SurroundingsText, values?: Record<string, number>) => string,
  appText: TextService['t'],
): Problems<PlaceField> {
  const problems: Problems<PlaceField> = {};
  const { own } = place;
  if (own) {
    if (!own.name.trim()) {
      problems.name = t('nameMissing');
    }
    if (!own.category) {
      problems.category = t('categoryMissing');
    }
    if (!coordinatesIn(own.position)) {
      problems.position = t('positionMissing');
    }
    if (own.phone.trim() && !PHONE.test(own.phone.trim())) {
      problems.phone = t('phoneWrong');
    }
  }
  const link = linkProblem(place.link);
  if (link) {
    problems.link = t(link);
  }
  const optional = !hasBenefit(place);
  for (const [field, max, mayMiss] of [
    ['note', MAX_NOTE, true],
    ['offer', MAX_OFFER, optional],
    ['redemption', MAX_REDEMPTION, optional],
  ] as const) {
    const rules = { mainLanguage, placeholders: PLACEHOLDERS, max, optional: mayMiss };
    Object.assign(problems, textProblems(field, place[field], rules, appText));
  }
  return problems;
}

export function incompletePlaces(places: readonly Place[], property: PropertyDto): LanguageCode[] {
  return incompleteLanguages(
    places.flatMap(({ note, offer, redemption }) => [note, offer, redemption]),
    property,
  );
}

/** Of what the map data say; undefined as long as that is not known. */
export function factsOf(
  place: Place,
  known: SurroundingsMapPlaceDto | undefined,
): Facts | undefined {
  if (place.own) {
    const { name, category, position, address, phone } = place.own;
    return {
      name: name.trim(),
      category: category ?? undefined,
      at: coordinatesIn(position),
      address: address.trim(),
      phone: phone.trim(),
      gone: false,
    };
  }
  return known && mapFacts(known);
}

export function mapFacts(known: SurroundingsMapPlaceDto): Facts {
  const { name, category, lat, lon, address, phone, gone } = known;
  return {
    name: name ?? undefined,
    category,
    at: typeof lat === 'number' && typeof lon === 'number' ? { lat, lon } : undefined,
    address: address ?? undefined,
    phone: phone ?? undefined,
    gone,
  };
}

/** The map data can hold a place twice: then both are shown as one, with the same facts. */
export function isSamePlace(one: SurroundingsMapPlaceDto, other: SurroundingsMapPlaceDto): boolean {
  return (
    !!one.name &&
    one.name === other.name &&
    one.category === other.category &&
    one.lat === other.lat &&
    one.lon === other.lon
  );
}
