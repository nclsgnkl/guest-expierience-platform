import { describe, expect, it } from 'vitest';

import { UMGEBUNG_LIVE, UMGEBUNG_MODULE } from './umgebung.definition';

const VIEW = {
  version: '7',
  mapVersion: null,
  position: { lat: 49, lon: 12 },
  categories: ['cafes', 'sights'],
  signature: { de: 'Familie Lindner', en: 'The Lindner family' },
  extras: {
    'node/1': {
      note: { de: 'Früh kommen', en: 'Come early' },
      images: [3, 4],
      recommended: true,
      partner: true,
      link: 'https://cafe.example/',
      benefit: {
        offer: { de: '10 % Rabatt' },
        redemption: { de: 'Karte zeigen', en: 'Show your card' },
        lastDay: '2026-12-31',
      },
    },
  },
};
const english = (text: Record<string, string>) => text['en'] ?? text['de']!;
const parsed = (view: object) => {
  const content = UMGEBUNG_MODULE.parse(view, 'de');
  return content && UMGEBUNG_MODULE.resolve(content, english);
};

const PLACE = {
  id: 'node/1',
  name: 'Café Wolkenlos',
  category: 'cafes',
  lat: 49.01,
  lon: 12.01,
  distance: 600,
};
const ANSWER = {
  loading: false,
  loadedAt: '2026-12-20T02:10:00Z',
  timeZone: 'Europe/Berlin',
  places: [PLACE],
};

describe('UMGEBUNG_MODULE', () => {
  it('resolves what the manager wrote, each text in the language it has', () => {
    const screen = parsed(VIEW)!;

    expect(screen.categories).toEqual(['cafes', 'sights']);
    expect(screen.signature).toBe('The Lindner family');
    expect(screen.texts.all).toBe('All');
    expect(screen.extras['node/1']).toEqual({
      note: 'Come early',
      images: [3, 4],
      recommended: true,
      partner: true,
      link: 'https://cafe.example/',
      benefit: { offer: '10 % Rabatt', redemption: 'Show your card', lastDay: '2026-12-31' },
    });
  });

  it('has no content without a position, filters or extras', () => {
    for (const broken of [
      null,
      'Talbrunn',
      { ...VIEW, position: null },
      { ...VIEW, position: { lat: '49', lon: 12 } },
      { ...VIEW, categories: 'cafes' },
      { ...VIEW, extras: null },
    ]) {
      expect(UMGEBUNG_MODULE.parse(broken, 'de')).toBeNull();
    }
  });

  it('leaves out only what it cannot read', () => {
    const screen = parsed({
      ...VIEW,
      categories: ['cafes', 'space travel', 'constructor'],
      signature: {},
      extras: {
        'node/1': {
          note: 7,
          images: 'none',
          link: 'javascript:alert(1)',
          benefit: { offer: { de: 'x' } },
          recommended: true,
        },
        'node/2': null,
      },
    })!;
    const nothing = { note: null, images: [], partner: false, link: null, benefit: null };

    expect(screen.categories).toEqual(['cafes']);
    expect(screen.signature).toBeNull();
    expect(screen.extras).toEqual({
      'node/1': { ...nothing, recommended: true },
      'node/2': { ...nothing, recommended: false },
    });
  });
});

it('takes stops, filters and a line from a jump, and nothing else', () => {
  const opened = (params: unknown) => UMGEBUNG_MODULE.parseParams!(params);

  expect(opened({ stops: ['a'] })).toEqual({ stops: ['a'], filters: [], line: null });
  expect(
    opened({ stops: ['a'], filters: ['cafes', 'stops', 'space travel', 7], line: '2A' }),
  ).toEqual({ stops: ['a'], filters: ['cafes', 'stops'], line: '2A' });
  for (const broken of [null, 'a', {}, { stops: 'a' }, { stops: [7] }]) {
    expect(opened(broken)).toBeNull();
  }
});

describe('UMGEBUNG_LIVE', () => {
  it('reads an answer, what is missing as unknown', () => {
    expect(UMGEBUNG_LIVE.parse(ANSWER)).toEqual({
      loading: false,
      loadedAt: Date.parse(ANSWER.loadedAt),
      timeZone: 'Europe/Berlin',
      places: [{ ...PLACE, address: null, phone: null, hours: null }],
      stops: [],
      route: null,
    });
  });

  const point = (name: string, rest: object = {}) => ({ name, lat: 49, lon: 12, ...rest });
  const ROUTE = {
    points: [point('A'), point('B', { only: 'C' }), point('C')],
    here: 1,
    legs: [
      { from: 0, to: 1 },
      { from: 1, to: 2 },
    ],
    ends: [0, 2],
    varies: true,
  };
  const route = (changed: object) =>
    UMGEBUNG_LIVE.parse({ ...ANSWER, route: { ...ROUTE, ...changed } })!.route;

  it('reads the way of a line', () => {
    const at = { lat: 49, lon: 12 };
    expect(route({})).toEqual({
      points: [
        { name: 'A', at, only: null },
        { name: 'B', at, only: 'C' },
        { name: 'C', at, only: null },
      ],
      here: 1,
      legs: [
        [0, 1],
        [1, 2],
      ],
      ends: [0, 2],
      varies: true,
    });
  });

  it('draws no connection to a stop without a position or that is not there', () => {
    const points = [point('A', { lat: null }), point('B'), point('C')];
    const legs = [...ROUTE.legs, { from: 1, to: 3 }, { from: '1', to: 2 }, null];
    const read = route({ points, legs, ends: [0, 2, 9] })!;

    expect(read.points[0]).toEqual({ name: 'A', at: null, only: null });
    expect(read.legs).toEqual([[1, 2]]);
    expect(read.ends).toEqual([0, 2]);
  });

  it('has no way of a line it cannot number the stops of', () => {
    for (const broken of [
      { points: [point('A'), { lat: 49, lon: 12 }, point('C')] },
      { points: null },
      { here: 3 },
      { legs: null },
      { ends: null },
    ]) {
      expect(route(broken)).toBeNull();
    }
  });

  const STOP = { id: 'a1', name: 'Ortsmitte', kind: 'tram', lat: 49, lon: 12, distance: 90 };

  it('reads the stops, and what is not known of one as unknown', () => {
    const answer = UMGEBUNG_LIVE.parse({
      ...ANSWER,
      stops: [
        { ...STOP, lines: ['1', '2'] },
        { ...STOP, lines: [], kind: 'rocket' },
        { ...STOP, lines: 'all', kind: 'constructor' },
        { ...STOP, name: null },
        { ...STOP, lat: null },
        null,
      ],
    })!;

    expect(answer.stops).toEqual([
      { ...STOP, lines: ['1', '2'] },
      { ...STOP, lines: [], kind: null },
      { ...STOP, lines: null, kind: null },
    ]);
    expect(UMGEBUNG_LIVE.parse({ ...ANSWER, stops: 'many' })!.stops).toEqual([]);
  });

  it('refuses what is no answer', () => {
    for (const broken of [null, [], 'places', {}, { ...ANSWER, places: null }]) {
      expect(UMGEBUNG_LIVE.parse(broken)).toBeNull();
    }
  });

  it('leaves out a place it cannot read, and of a place the hours it cannot', () => {
    const answer = UMGEBUNG_LIVE.parse({
      ...ANSWER,
      loadedAt: 'last week',
      timeZone: 'Middle/Earth',
      places: [
        { ...PLACE, hours: ['always'] },
        { ...PLACE, name: ' ' },
        { ...PLACE, category: 'space travel' },
        { ...PLACE, distance: null },
        { ...PLACE, lat: undefined },
        null,
      ],
    })!;

    expect(answer).toMatchObject({ loadedAt: null, timeZone: null });
    expect(answer.places).toHaveLength(1);
    expect(answer.places[0]!.hours).toBeNull();
  });

  it('is of use as soon as there is a place or stop, also while more are being loaded', () => {
    const own = UMGEBUNG_LIVE.parse({ ...ANSWER, loading: true })!;
    const none = UMGEBUNG_LIVE.parse({ ...ANSWER, loading: true, places: [] })!;
    const stops = UMGEBUNG_LIVE.parse({ ...ANSWER, loading: true, places: [], stops: [STOP] })!;

    expect([UMGEBUNG_LIVE.ready!(own), UMGEBUNG_LIVE.pending!(own)]).toEqual([true, true]);
    expect(UMGEBUNG_LIVE.ready!(stops)).toBe(true);
    expect([UMGEBUNG_LIVE.ready!(none), UMGEBUNG_LIVE.pending!(none)]).toEqual([false, true]);
  });
});
