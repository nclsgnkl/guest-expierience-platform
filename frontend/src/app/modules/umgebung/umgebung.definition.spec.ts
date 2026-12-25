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

describe('UMGEBUNG_LIVE', () => {
  it('reads an answer, what is missing as unknown', () => {
    expect(UMGEBUNG_LIVE.parse(ANSWER)).toEqual({
      loading: false,
      loadedAt: Date.parse(ANSWER.loadedAt),
      timeZone: 'Europe/Berlin',
      places: [{ ...PLACE, address: null, phone: null, hours: null }],
    });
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

  it('is of use as soon as there is a place, also while more are being loaded', () => {
    const own = UMGEBUNG_LIVE.parse({ ...ANSWER, loading: true })!;
    const none = UMGEBUNG_LIVE.parse({ ...ANSWER, loading: true, places: [] })!;

    expect([UMGEBUNG_LIVE.ready!(own), UMGEBUNG_LIVE.pending!(own)]).toEqual([true, true]);
    expect([UMGEBUNG_LIVE.ready!(none), UMGEBUNG_LIVE.pending!(none)]).toEqual([false, true]);
  });
});
