import { afterEach, describe, expect, it, vi } from 'vitest';

import { INFO_MODULE } from './info.definition';

const text = (de: string, en = de) => ({ de, en });
const ROW = { label: text('Label'), value: text('Value'), style: 'TEXT' };

function topic(id: string, changes: object = {}) {
  return { id, title: text('Titel'), lede: {}, rows: [ROW], links: [], ...changes };
}

const many = <T>(count: number, one: (index: number) => T) =>
  Array.from({ length: count }, (_, index) => one(index));

describe('INFO_MODULE', () => {
  afterEach(() => vi.restoreAllMocks());

  it('parses 20 topics with 10 rows and texts that filled placeholders pushed past the limits', () => {
    const long = text('x'.repeat(300));
    const rows = many(10, () => ({ label: long, value: long, style: 'FACT' }));
    const view = { topics: many(20, (i) => topic(`t${i}`, { title: long, lede: long, rows })) };

    const content = INFO_MODULE.parse(view, 'de');

    expect(content?.topics).toHaveLength(20);
    expect(content?.topics[19]?.rows[9]?.value['de']).toHaveLength(300);
  });

  it('takes an empty lede, as the server sends it, for none', () => {
    expect(INFO_MODULE.parse({ topics: [topic('a')] }, 'de')?.topics[0]?.lede).toBeNull();
  });

  const one = (changes: object) => ({ topics: [topic('a', changes)] });

  it.each([
    ['21 topics', { topics: many(21, (i) => topic(`t${i}`)) }],
    ['no topic', { topics: [] }],
    ['a null topic', { topics: [null] }],
    ['the same id twice', { topics: [topic('a'), topic('a')] }],
    ['a topic without id', one({ id: undefined })],
    ['a title without the default language', one({ title: { en: 'A' } })],
    ['a lede without the default language', one({ lede: { en: 'A' } })],
    ['11 rows', one({ rows: many(11, () => ROW) })],
    ['a null row', one({ rows: [null] })],
    ['a blank value', one({ rows: [{ ...ROW, value: text(' ') }] })],
    ['a value that is no language map', one({ rows: [{ ...ROW, value: 'B' }] })],
    ['an unknown style', one({ rows: [{ ...ROW, style: 'HUGE' }] })],
    ['an unknown link', one({ links: ['settings'] })],
    ['a link twice', one({ links: ['wlan', 'wlan'] })],
    ['the answer of the version before', { rows: [ROW] }],
    ['no view', null],
  ])('cannot show %s', (_, broken) => {
    expect(INFO_MODULE.parse(broken, 'de')).toBeNull();
  });

  it('logs nothing when it rejects — the content may be a code', () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined),
    );

    INFO_MODULE.parse(one({ links: ['settings'] }), 'de');

    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it('resolves every text through the language the app picks', () => {
    const content = INFO_MODULE.parse(
      one({
        title: text('Abreise', 'Departure'),
        lede: text('Bitte', 'Please'),
        rows: [{ label: text('Bis', 'By'), value: text('11 Uhr', '11 am'), style: 'FACT' }],
        links: ['wlan'],
      }),
      'de',
    )!;

    expect(INFO_MODULE.resolve(content, (value) => value['en']!)).toEqual({
      topics: [
        {
          id: 'a',
          title: 'Departure',
          lede: 'Please',
          rows: [{ label: 'By', value: '11 am', style: 'FACT' }],
          links: ['wlan'],
        },
      ],
      texts: { related: 'Related' },
    });
  });

  it('opens a topic only when told one', () => {
    expect(INFO_MODULE.parseParams!({ topic: 'a' })).toEqual({ topic: 'a' });
    expect(INFO_MODULE.parseParams!({ topic: 3 })).toBeNull();
    expect(INFO_MODULE.parseParams!(null)).toBeNull();
  });
});
