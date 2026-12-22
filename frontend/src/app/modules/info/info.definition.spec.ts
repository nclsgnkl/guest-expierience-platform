import { afterEach, describe, expect, it, vi } from 'vitest';

import { INFO_MODULE } from './info.definition';

function view(rowCount: number, valueLength: number): unknown {
  return {
    rows: Array.from({ length: rowCount }, (_, index) => ({
      label: { de: `Label ${index}`, en: `Label ${index}` },
      value: { de: 'x'.repeat(valueLength), en: 'x'.repeat(valueLength) },
    })),
  };
}

describe('INFO_MODULE', () => {
  afterEach(() => vi.restoreAllMocks());

  it('parses 10 rows with a 240-character value — both bounds exactly met', () => {
    const content = INFO_MODULE.parse(view(10, 240), 'de');

    expect(content?.rows).toHaveLength(10);
    expect(content?.rows[0]?.value['de']).toHaveLength(240);
  });

  it.each([
    ['11 rows', view(11, 10)],
    ['a 241-character value', view(1, 241)],
    ['no entry for the default language', { rows: [{ label: { en: 'A' }, value: { en: 'B' } }] }],
    ['a blank default entry', { rows: [{ label: { de: ' ' }, value: { de: 'B' } }] }],
    ['a value that is no language map', { rows: [{ label: { de: 'A' }, value: 'B' }] }],
    ['a null row', { rows: [null] }],
    ['rows that are no list', { rows: 'not-an-array' }],
    ['another shape altogether', { ssid: 'Haus' }],
    ['no view', null],
  ])('cannot show %s', (_, broken) => {
    expect(INFO_MODULE.parse(broken, 'de')).toBeNull();
  });

  it('logs nothing when it rejects — the content may be a password', () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined),
    );

    INFO_MODULE.parse(view(1, 241), 'de');

    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it('resolves every label and value through the language the app picks', () => {
    const content = INFO_MODULE.parse(
      {
        rows: [{ label: { de: 'Abreise', en: 'Departure' }, value: { de: '11 Uhr', en: '11 am' } }],
      },
      'de',
    )!;

    expect(INFO_MODULE.resolve(content, (value) => value['en']!)).toEqual({
      rows: [{ label: 'Departure', value: '11 am' }],
    });
  });
});
