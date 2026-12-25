import { describe, expect, it } from 'vitest';

import { TRANSIT_LIVE, TRANSIT_MODULE } from './transit.definition';

const DEPARTURE = {
  id: 'a',
  stop: 'ortsmitte',
  line: '19',
  mode: 'BUS',
  destination: 'Hauptbahnhof',
  destinationStation: 'hbf',
  scheduled: '2026-12-23T12:00:00Z',
  expected: '2026-12-23T12:02:00Z',
  realtime: false,
  cancelled: false,
  endsEarly: false,
  stops: [
    {
      name: 'Hauptbahnhof',
      station: 'hbf',
      scheduled: '2026-12-23T12:21:00Z',
      time: '2026-12-23T12:20:00Z',
    },
  ],
};
const ANSWER = {
  serverTime: '2026-12-23T11:55:00Z',
  asOf: '2026-12-23T11:54:00Z',
  timeZone: 'Europe/Berlin',
  stops: [{ key: 'ortsmitte', lines: ['19'] }],
  departures: [DEPARTURE],
  destinations: [{ station: 'hbf', names: ['Hauptbahnhof'], lines: ['19'] }],
};

describe('TRANSIT_MODULE', () => {
  it('takes stops and a line from a jump, as the widget and the surroundings make it, and nothing else', () => {
    const { parseParams, widgets } = TRANSIT_MODULE;
    const [widget] = Object.values(widgets!);
    expect(parseParams!(widget!.jumpParams!({ stopKey: 'a' }))).toEqual({ stops: ['a'] });
    expect(parseParams!({ stops: ['a', 'b'] })).toEqual({ stops: ['a', 'b'] });
    expect(parseParams!({ stops: ['a'], line: 'RB 64' })).toEqual({ stops: ['a'], line: 'RB 64' });
    expect(parseParams!({ stops: ['a'], line: 7 })).toEqual({ stops: ['a'] });
    for (const broken of [null, 'a', {}, { stop: 'a' }, { stops: 'a' }, { stops: [7] }]) {
      expect(parseParams!(broken)).toBeNull();
    }
  });

  it('takes the stops in their order and nothing without one', () => {
    const stops = [
      { key: 'b', name: 'Ortsmitte' },
      { key: 'a', name: 'Kirche' },
    ];

    expect(TRANSIT_MODULE.parse({ stops }, 'de')).toEqual({ stops });
    for (const broken of [
      null,
      {},
      { stops: [] },
      { stops: [null] },
      { stops: [stops[0], { key: 'c', name: ' ' }] },
      { stops: [{ name: 'Ortsmitte' }] },
    ]) {
      expect(TRANSIT_MODULE.parse(broken, 'de')).toBeNull();
    }
  });
});

describe('TRANSIT_LIVE', () => {
  it('reads an answer, its times as epoch milliseconds', () => {
    const board = TRANSIT_LIVE.parse(ANSWER)!;

    expect(board.asOf).toBe(Date.parse(ANSWER.asOf));
    expect(board.departures[0]).toMatchObject({
      stop: 'ortsmitte',
      expected: Date.parse(DEPARTURE.expected),
      platform: null,
      stops: [
        {
          name: 'Hauptbahnhof',
          station: 'hbf',
          scheduled: Date.parse('2026-12-23T12:21:00Z'),
          time: Date.parse('2026-12-23T12:20:00Z'),
        },
      ],
    });
    expect(TRANSIT_LIVE.pending!(board)).toBe(false);
  });

  it.each([undefined, null])('waits without asOf (%s) only while the box loads', (asOf) => {
    const answer = {
      serverTime: ANSWER.serverTime,
      asOf,
      stops: [{ key: 'ortsmitte', lines: null }],
      departures: [],
      destinations: [],
    };
    const loading = TRANSIT_LIVE.parse({ ...answer, loading: true })!;

    expect(loading.asOf).toBeNull();
    expect(TRANSIT_LIVE.pending!(loading)).toBe(true);
    expect(TRANSIT_LIVE.pending!(TRANSIT_LIVE.parse({ ...answer, loading: false })!)).toBe(false);
  });

  it.each([
    ['with data', ANSWER, true],
    ['while only another stop has data', { ...ANSWER, asOf: null, departures: [] }, true],
    [
      'without data for any stop',
      { ...ANSWER, asOf: null, departures: [], stops: [{ key: 'ortsmitte', lines: null }] },
      false,
    ],
    [
      'while another stop has data but no departures',
      {
        ...ANSWER,
        asOf: null,
        departures: [],
        stops: [{ key: 'ortsmitte' }, { key: 'arkaden', lines: [] }],
      },
      true,
    ],
    // as stored on the kiosk before `lines` could be null
    [
      'with an earlier answer',
      { ...ANSWER, stops: [...ANSWER.stops, { key: 'neu', lines: [] }] },
      true,
    ],
  ])('says whether the screen can be used %s, loading or not', (_, answer, usable) => {
    for (const loading of [true, false]) {
      const board = TRANSIT_LIVE.parse({ ...answer, loading })!;
      expect(TRANSIT_LIVE.ready!(board)).toBe(usable);
      expect(TRANSIT_LIVE.pending!(board)).toBe(loading);
    }
  });

  it.each([[['19']], [[]], [undefined]])('reads the lines of a destination: %s', (lines) => {
    const destinations = [{ station: 'hbf', names: ['Hauptbahnhof'], lines }];
    expect(TRANSIT_LIVE.parse({ ...ANSWER, destinations })!.destinations[0]!.lines).toEqual(
      lines ?? null,
    );
  });

  it('leaves an unknown time zone to the device', () => {
    expect(TRANSIT_LIVE.parse({ ...ANSWER, timeZone: 'Mars/Olympus' })!.timeZone).toBeNull();
  });

  it.each([
    ['nothing', null],
    ['no server time', { ...ANSWER, serverTime: undefined }],
    ['no stops', { ...ANSWER, stops: undefined }],
    ['a stop with unreadable lines', { ...ANSWER, stops: [{ key: 'ortsmitte', lines: 'all' }] }],
    ['no word on the stop', { ...ANSWER, departures: [{ ...DEPARTURE, stop: undefined }] }],
    ['no list', { ...ANSWER, departures: null }],
    ['no destinations', { ...ANSWER, destinations: undefined }],
    ['a nameless destination', { ...ANSWER, destinations: [{ station: 'hbf', names: [] }] }],
    [
      'a destination with unreadable lines',
      { ...ANSWER, destinations: [{ station: 'hbf', names: ['Hauptbahnhof'], lines: [19] }] },
    ],
    ['an unreadable asOf', { ...ANSWER, asOf: 'soon' }],
    ['a departure without a time', { ...ANSWER, departures: [{ ...DEPARTURE, expected: '' }] }],
    ['no word on realtime', { ...ANSWER, departures: [{ ...DEPARTURE, realtime: undefined }] }],
    ['a departure without stops', { ...ANSWER, departures: [{ ...DEPARTURE, stops: null }] }],
    ['no station key', { ...ANSWER, departures: [{ ...DEPARTURE, destinationStation: null }] }],
    ['a broken stop', { ...ANSWER, departures: [{ ...DEPARTURE, stops: [null] }] }],
  ])('rejects %s', (_, broken) => {
    expect(TRANSIT_LIVE.parse(broken)).toBeNull();
  });
});
