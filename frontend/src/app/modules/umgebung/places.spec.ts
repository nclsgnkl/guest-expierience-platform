import { describe, expect, it } from 'vitest';

import {
  distanceTexts,
  filtersOf,
  guestPlaces,
  matches,
  phoneTarget,
  type Extras,
  type GuestPlace,
  type Place,
  type Stop,
} from './places';
import { UMGEBUNG_TEXTS, type UmgebungTexts } from './umgebung.texts';

const DE = Object.fromEntries(
  Object.entries(UMGEBUNG_TEXTS).map(([key, { de }]) => [key, de]),
) as UmgebungTexts;
const TODAY = '2026-12-25';

const place = (id: string, distance: number, rest: Partial<Place> = {}): Place => ({
  id,
  name: id,
  category: 'cafes',
  lat: 49.0123456,
  lon: 12.1,
  distance,
  address: null,
  phone: null,
  hours: null,
  ...rest,
});
const extras = (rest: Partial<Extras> = {}): Extras => ({
  note: null,
  images: [],
  recommended: false,
  partner: false,
  link: null,
  benefit: null,
  ...rest,
});
const ids = (places: readonly GuestPlace[]) => places.map(({ id }) => id);

describe('guestPlaces', () => {
  it('puts the recommended first, each group by distance, whatever order the box had', () => {
    const places = guestPlaces(
      [place('a', 10), place('far tip', 900), place('b', 5), place('near tip', 300)],
      { 'far tip': extras({ recommended: true }), 'near tip': extras({ recommended: true }) },
      TODAY,
    );
    expect(ids(places)).toEqual(['near tip', 'far tip', 'b', 'a']);
  });

  it('ignores extras without a place, and shows a place without extras', () => {
    const places = guestPlaces([place('a', 10)], { gone: extras({ recommended: true }) }, TODAY);

    expect(places).toMatchObject([{ ...place('a', 10), ...extras() }]);
  });

  it('ends a benefit after its last day', () => {
    const benefitUntil = (lastDay: string | null) =>
      guestPlaces(
        [place('a', 10)],
        { a: extras({ benefit: { offer: 'x', redemption: 'y', lastDay } }) },
        TODAY,
      )[0]!.benefit;

    expect(benefitUntil(null)).not.toBeNull();
    expect(benefitUntil(TODAY)).not.toBeNull();
    expect(benefitUntil('2026-12-24')).toBeNull();
  });
});

it('offers only filters that lead to a place, and "all" for every other category', () => {
  const known = [place('café', 1), place('pharmacy', 2, { category: 'health' })];
  const places = guestPlaces(known, {}, TODAY);
  const filters = filtersOf(places, ['restaurants', 'cafes']);

  expect(filters).toEqual(['all', 'cafes']);
  expect(places.filter((entry) => matches(entry, 'all'))).toHaveLength(2);
  expect(ids(places.filter((entry) => matches(entry, 'cafes')))).toEqual(['café']);

  const tip = guestPlaces(known, { pharmacy: extras({ recommended: true }) }, TODAY);
  expect(filtersOf(tip, ['cafes'])).toEqual(['recommendations', 'all', 'cafes']);
  expect(ids(tip.filter((entry) => matches(entry, 'recommendations')))).toEqual(['pharmacy']);
});

describe('stops', () => {
  const stop = (id: string, distance: number, rest: Partial<Stop> = {}): Stop => ({
    id,
    name: id,
    lat: 49,
    lon: 12,
    distance,
    kind: null,
    lines: null,
    ...rest,
  });

  it('are a filter of their own after the categories, and no part of "all"', () => {
    const places = guestPlaces([place('café', 20)], {}, TODAY, [stop('far', 90_000), stop('b', 5)]);

    expect(ids(places)).toEqual(['b', 'café', 'far']);
    expect(filtersOf(places, ['cafes'])).toEqual(['all', 'cafes', 'stops']);
    expect(ids(places.filter((entry) => matches(entry, 'all')))).toEqual(['café']);
    expect(ids(places.filter((entry) => matches(entry, 'stops')))).toEqual(['b', 'far']);
  });

  it('are the only filter without a place', () => {
    const stops = guestPlaces([], {}, TODAY, [stop('a', 5)]);
    expect(filtersOf(stops, ['cafes'])).toEqual(['stops']);
  });

  it('show what serves them, neutral while that is not known', () => {
    const icons = guestPlaces([], {}, TODAY, [stop('a', 1, { kind: 'tram' }), stop('b', 2)]);
    expect(icons.map(({ icon }) => icon)).toEqual(['phosphorTram', 'phosphorMapPin']);
  });
});

it.each([
  [0, '0 m'],
  [448, '450 m'],
  [994, '990 m'],
  [996, '1 km'],
  [1249, '1,2 km'],
  [12_400, '12 km'],
  [1_234_567, '1.235 km'],
])('says %i metres as %s', (metres, text) => {
  expect(distanceTexts(DE)(metres).replace('\u00a0', ' ')).toBe(text);
});

describe('phoneTarget', () => {
  const target = (rest: Partial<Place & Extras>) =>
    phoneTarget({ ...place('Café & Bar', 1), ...extras(), ...rest }, DE);
  const query = (address: string) => new URL(address).searchParams.get('query');

  it('looks a place up by name and full address', () => {
    const { address, caption } = target({ address: 'Dorfstr. 3, 12345 Talbrunn' });

    expect(address).toMatch(/^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=/);
    expect(query(address)).toBe('Café & Bar, Dorfstr. 3, 12345 Talbrunn');
    expect(caption).toBe(DE.opensPlace);
  });

  it.each([
    ['no address', null],
    ['one without a town', 'Dorfstr. 3'],
    ['one too long for a readable code', `${'ü'.repeat(100)}, 12345 Talbrunn`],
  ])('opens the position with %s: the name alone may be another branch', (_, address) => {
    const opened = target({ address });

    expect(query(opened.address)).toBe('49.01235,12.10000');
    expect(opened.caption).toBe(DE.opensPosition);
  });

  it("opens the host's own link instead and names where it leads", () => {
    const link = 'https://www.fuchsgrund.example/karte?tag=heute';

    expect(target({ link, address: 'Dorfstr. 3, 12345 Talbrunn' })).toEqual({
      address: link,
      caption: 'Code scannen: öffnet fuchsgrund.example',
    });
  });
});
