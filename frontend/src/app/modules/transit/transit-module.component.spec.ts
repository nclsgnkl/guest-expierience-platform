import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LIVE_WAITING, type LiveQuery, type LiveState } from '../../core/modules/module-api';
import { TransitModuleComponent } from './transit-module.component';
import { TRANSIT_LIVE, TRANSIT_MODULE } from './transit.definition';

/** The server's clock: 13:00 at the stop. */
const SERVER = Date.parse('2026-12-23T12:00:00Z');
const at = (minutes: number) => new Date(SERVER + minutes * 60_000).toISOString();

const trip = (id: string, minutes: number, destination: string, ...stops: string[]) => ({
  id,
  stop: 'ortsmitte',
  line: id.toUpperCase(),
  mode: 'BUS',
  destination,
  destinationStation: destination,
  scheduled: at(minutes),
  expected: at(minutes),
  realtime: false,
  cancelled: false,
  endsEarly: false,
  stops: stops.map((name) => ({
    name,
    station: name,
    scheduled: at(minutes + 10),
    time: at(minutes + 10),
  })),
});

const TRIPS = [
  trip('a', 2, 'Nordheim', 'Arkaden', 'Nordheim'),
  trip('b', 8, 'Südwest', 'Klinikum', 'Südwest'),
  trip('c', 20, 'Nordheim', 'Nordheim'),
];

/** Where the trips end, as the server lists it. */
function ends(departures: { destination: string; destinationStation: string }[]) {
  const names = new Map<string, Set<string>>();
  for (const { destination, destinationStation } of departures) {
    names.set(destinationStation, (names.get(destinationStation) ?? new Set()).add(destination));
  }
  return [...names].map(([station, set]) => ({
    station,
    names: [...set].sort((a, b) => b.length - a.length),
  }));
}

const STOPS = [
  { key: 'ortsmitte', name: 'Ortsmitte' },
  { key: 'arkaden', name: 'Arkaden' },
  { key: 'klinikum', name: 'Klinikum' },
];

/** The lines of each stop, as every answer brings them. */
const LINES = STOPS.map(({ key }, i) => ({ key, lines: [String(i + 1)] }));

/** An answer as the service holds it, received now on a device that is 7 min slow. */
function live(
  departures: (typeof TRIPS)[number][] | ReturnType<typeof trip>[],
  {
    asOfMinutes = -1,
    failed = false,
    asOf = at(asOfMinutes) as string | null,
    query = undefined as LiveQuery | undefined,
    destinations = ends(departures),
    stops = [{ key: 'ortsmitte', lines: [] as string[] }],
  } = {},
): LiveState {
  const data = TRANSIT_LIVE.parse({
    serverTime: at(0),
    asOf,
    timeZone: 'Europe/Berlin',
    stops,
    departures,
    destinations,
  });
  return { data, receivedAt: Date.now(), failed, ...(query && { query }) };
}

describe('TransitModuleComponent', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(SERVER - 7 * 60_000);
    TestBed.resetTestingModule();
  });

  afterEach(() => vi.useRealTimers());

  function render(state: LiveState, stored = STOPS.slice(0, 1)) {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(TransitModuleComponent);
    const content = (stops: typeof STOPS) =>
      TRANSIT_MODULE.resolve({ stops }, (value) => value['de']!);
    fixture.componentRef.setInput('content', content(stored));
    fixture.componentRef.setInput('live', state);
    const narrow = vi.fn<(query: LiveQuery) => void>();
    fixture.componentRef.setInput('narrow', narrow);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const all = (selector: string) =>
      [...element.querySelectorAll<HTMLElement>(selector)].map((node) => node.textContent!.trim());
    return {
      fixture,
      element,
      all,
      text: () => element.textContent!,
      lines: () => all('.transit__row .transit__line'),
      /** The query the screen asked for last. */
      asked: () => narrow.mock.lastCall![0],
      tap(selector: string) {
        // the popovers live in the overlay container, outside the screen
        document.querySelector<HTMLElement>(selector)!.click();
        fixture.detectChanges();
      },
      options: () =>
        [...document.querySelectorAll<HTMLElement>('.filter__option')].map((node) =>
          node.textContent!.trim(),
        ),
      towards(label: string) {
        this.tap('.filter__open--direction');
        [...document.querySelectorAll<HTMLElement>('.filter__option')]
          .find((node) => node.textContent!.trim() === label)!
          .click();
        fixture.detectChanges();
      },
      /** The stored stops changed. */
      store(stops: typeof STOPS) {
        fixture.componentRef.setInput('content', content(stops));
        fixture.detectChanges();
      },
      heading: () => element.querySelector('.stops__name')!.textContent!.trim(),
      openStops() {
        this.tap('.stops__switch');
      },
      /** Taps the checkbox or the name of a stop in the open list. */
      stopTap(part: 'check' | 'only', name: string) {
        const option = [...document.querySelectorAll('.stops__option')].find(
          (node) => node.querySelector('.stops__title')!.textContent!.trim() === name,
        )!;
        option.querySelector<HTMLButtonElement>(`.stops__${part}`)!.click();
        fixture.detectChanges();
      },
      meta: () => all('.transit__meta').map((meta) => meta.replace(/\s+/g, ' ')),
      from: () => element.querySelector('.route__from')!.textContent!.replace(/\s+/g, ' ').trim(),
      rows: () => [...element.querySelectorAll<HTMLButtonElement>('.transit__row')],
      update(next: LiveState) {
        fixture.componentRef.setInput('live', next);
        fixture.detectChanges();
      },
      pass(minutes: number) {
        vi.advanceTimersByTime(minutes * 60_000);
        fixture.detectChanges();
      },
    };
  }

  it('counts down by the server clock and drops what has left', () => {
    const screen = render(live(TRIPS));
    expect(screen.all('.transit__time')).toEqual(['in 2 min', 'in 8 min', 'in 20 min']);

    screen.pass(3);

    expect(screen.lines()).toEqual(['B', 'C']);
    expect(screen.all('.transit__time')).toEqual(['in 5 min', 'in 17 min']);
  });

  it('follows the next running trip until the guest picks one', () => {
    const screen = render(live([{ ...TRIPS[0]!, cancelled: true }, TRIPS[1]!, TRIPS[2]!]));
    const route = () => screen.all('.route__call-name');
    expect(screen.all('.transit__time')[0]).toBe('Fällt aus');
    expect(route()).toEqual(['Klinikum', 'Südwest']);

    screen.rows()[2]!.click();
    screen.fixture.detectChanges();
    expect(route()).toEqual(['Nordheim']);
    expect(screen.rows()[2]!.getAttribute('aria-pressed')).toBe('true');

    screen.update(live([TRIPS[1]!]));
    expect(route()).toEqual(['Klinikum', 'Südwest']);
  });

  it('says "pünktlich" only with realtime, and not from an answer older than 5 minutes', () => {
    const trips = [{ ...TRIPS[0]!, realtime: true }, TRIPS[1]!];
    const screen = render(live(trips));
    expect(screen.all('.transit__on-time')).toEqual(['pünktlich']);
    expect(screen.rows()[0]!.textContent).toContain('pünktlich');

    screen.update(live(trips, { failed: true }));
    expect(screen.text()).toContain('pünktlich');
    screen.update(live(trips, { asOfMinutes: -6 }));
    expect(screen.text()).not.toContain('pünktlich');
  });

  it('says "früher" in list, way and arrival, and greys the bus until its planned time', () => {
    const early = {
      ...TRIPS[1]!,
      realtime: true,
      scheduled: at(8),
      expected: at(4),
      stops: [
        { name: 'Klinikum', station: 'Klinikum', scheduled: at(12), time: at(9) },
        { name: 'Südwest', station: 'Südwest', scheduled: at(18), time: at(14) },
      ],
    };
    const screen = render(live([early, TRIPS[0]!, TRIPS[2]!]));
    const row = () => screen.element.querySelector('.transit__row--early');

    expect(row()!.querySelector('.transit__when')!.textContent).toMatch(/früher\s*13:08\s*13:04/);
    expect(screen.all('.route__call-early')).toEqual(['früher', 'früher']);
    expect(screen.all('.route__call-planned')).toEqual(['13:12', '13:18']);

    screen.towards('Südwest');
    screen.update(live([early], { query: screen.asked() }));
    expect(row()!.querySelector('.transit__meta')!.textContent).toMatch(
      /Bus\s*·\s*Ankunft 13:14\s*13:18\s*früher/,
    );

    screen.tap('.filter__clear--direction');
    screen.update(live([early, TRIPS[0]!, TRIPS[2]!], { asOfMinutes: 0 }));
    expect(screen.element.querySelector('.transit__row--gone')).toBeNull();

    // past 13:04, when it left, before 13:08, when it should have
    screen.pass(4.75);
    expect(screen.lines()).toEqual(['B', 'C']);
    expect(row()!.classList).toContain('transit__row--gone');
    expect(screen.all('.transit__time')).toEqual(['13:04', 'in 15 min']);

    screen.pass(4);
    expect(screen.lines()).toEqual(['C']);
  });

  it('never preselects a bus that has left, but shows its way when tapped', () => {
    const left = { ...TRIPS[1]!, scheduled: at(8), expected: at(-2) };
    const screen = render(live([left, TRIPS[0]!]));
    const pressed = () => screen.rows().map((row) => row.getAttribute('aria-pressed'));
    expect(pressed()).toEqual(['false', 'true']);

    screen.rows()[0]!.click();
    screen.fixture.detectChanges();
    expect(pressed()).toEqual(['true', 'false']);
    expect(screen.all('.route__call-name')).toEqual(['Klinikum', 'Südwest']);

    // alone under its filter: listed, with nothing chosen for the guest
    screen.towards('Südwest');
    screen.update(live([left], { query: screen.asked() }));
    expect(screen.lines()).toEqual(['B']);
    expect(pressed()).toEqual(['false']);
    expect(screen.element.querySelector('.transit__route')).toBeNull();
  });

  it('does not show only departed buses from an old answer', () => {
    const left = { ...TRIPS[1]!, scheduled: at(8), expected: at(-2) };

    expect(render(live([left], { failed: true })).text()).toContain('gerade nicht verfügbar');
  });

  it('asks the server for a direction and marks where the guest wants to go', () => {
    const screen = render(live(TRIPS));
    screen.tap('.filter__open--direction');
    expect(screen.options()).toEqual(['Nordheim', 'Südwest']);
    screen.tap('.filter__open--direction');

    screen.towards('Südwest');
    expect(screen.asked()).toEqual({ to: 'Südwest' });
    // what is held answers another choice
    expect(screen.rows()).toHaveLength(0);
    expect(screen.text()).toContain('werden geladen');

    screen.update(live([TRIPS[1]!], { query: { to: 'Südwest' }, destinations: ends(TRIPS) }));
    expect(screen.lines()).toEqual(['B']);
    expect(screen.all('.route__call--sought .route__call-name')).toEqual(['Südwest']);
    expect(screen.all('.transit__meta').map((meta) => meta.replace(/\s+/g, ' '))).toEqual([
      'Bus · Ankunft 13:18',
    ]);

    screen.tap('.filter__clear--direction');
    expect(screen.asked()).toEqual({});
  });

  it('asks from a tapped half hour and returns to now once it is reached', () => {
    const screen = render(live(TRIPS));
    screen.tap('.filter__open--from');
    const slot = (time: string) =>
      [...document.querySelectorAll<HTMLButtonElement>('.picker__slot')].find(
        (button) => button.textContent!.trim() === time,
      )!;
    expect(slot('13:00').disabled).toBe(true);

    slot('13:30').click();
    screen.fixture.detectChanges();

    expect(screen.asked()).toEqual({ from: '2026-12-23T13:30' });
    expect(document.querySelector('.picker__slot')).toBeNull();
    expect(screen.element.querySelector('.filter__open--from')!.textContent).toContain(
      'Ab heute, 13:30',
    );

    screen.pass(30);
    expect(screen.asked()).toEqual({});
  });

  it('reaches another day of the week, and goes back to now by the cross', () => {
    const screen = render(live(TRIPS));
    screen.tap('.filter__open--from');
    screen.tap('.picker__more');
    screen.tap('.picker__date:nth-child(2)');
    screen.tap('.picker__slot:not([disabled])');

    expect(screen.asked()).toEqual({ from: '2026-12-26T00:00' });
    screen.tap('.filter__clear--from');
    expect(screen.asked()).toEqual({});
  });

  it('says that nothing matches, and keeps the filters to change that', () => {
    const screen = render(live(TRIPS));
    screen.towards('Südwest');

    screen.update(live([], { query: { to: 'Südwest' }, destinations: ends(TRIPS) }));

    expect(screen.text()).toContain('Keine Abfahrten für diese Auswahl.');
    screen.tap('.filter__clear--direction');
    expect(screen.asked()).toEqual({});
  });

  it('keeps the filters while the answer without them is on its way', () => {
    const screen = render(live(TRIPS));
    screen.towards('Südwest');
    screen.update(live([TRIPS[1]!], { query: { to: 'Südwest' }, destinations: ends(TRIPS) }));

    screen.tap('.filter__clear--direction');

    expect(screen.text()).toContain('werden geladen');
    expect(screen.element.querySelector('.filter__open--from')).not.toBeNull();
  });

  it.each([
    ['both panels', TRIPS, 1],
    ['the list alone, as before', TRIPS.map((t) => ({ ...t, stops: [] })), 0],
  ])('waits for an answer in %s', (_, trips, routePanels) => {
    const screen = render(live(trips));
    screen.towards('Südwest');

    expect(screen.element.querySelector('.transit__main app-loading-spinner')).not.toBeNull();
    expect(screen.element.querySelectorAll('.transit__route app-loading-spinner')).toHaveLength(
      routePanels,
    );
    expect(screen.rows()).toHaveLength(0);
  });

  it('keeps one list and one way after quick filter changes', () => {
    const screen = render(live(TRIPS));
    screen.towards('Südwest');
    screen.tap('.filter__clear--direction');
    screen.towards('Nordheim');
    screen.update(live([TRIPS[0]!], { query: screen.asked(), destinations: ends(TRIPS) }));

    expect(screen.element.querySelectorAll('.transit__list')).toHaveLength(1);
    expect(screen.element.querySelectorAll('.transit__way')).toHaveLength(1);
    expect(screen.element.querySelector('app-loading-spinner')).toBeNull();
  });

  it('holds a slow answer back until the spinner has had its time', () => {
    const screen = render(live(TRIPS));
    screen.towards('Südwest');
    const answer = () =>
      screen.update(live([TRIPS[1]!], { query: screen.asked(), destinations: ends(TRIPS) }));
    const after = (ms: number) => {
      vi.advanceTimersByTime(ms);
      screen.fixture.detectChanges();
    };
    const spinner = () => screen.element.querySelector('app-loading-spinner');

    after(500);
    answer();
    after(299);
    expect(spinner()).not.toBeNull();
    expect(screen.rows()).toHaveLength(0);

    after(1);
    expect(spinner()).toBeNull();
    expect(screen.lines()).toEqual(['B']);
  });

  it('ends in the last choice when it changes while the spinner is held', () => {
    const screen = render(live(TRIPS));
    screen.towards('Südwest');
    const after = (ms: number) => {
      vi.advanceTimersByTime(ms);
      screen.fixture.detectChanges();
    };
    after(500);
    screen.update(live([TRIPS[1]!], { query: screen.asked(), destinations: ends(TRIPS) }));

    screen.towards('Nordheim');
    after(1000);
    expect(screen.rows()).toHaveLength(0);
    screen.update(live([TRIPS[0]!], { query: screen.asked(), destinations: ends(TRIPS) }));

    // it has shown long enough: nothing more to wait for
    expect(screen.lines()).toEqual(['A']);
    expect(screen.element.querySelectorAll('.transit__list')).toHaveLength(1);
    expect(screen.element.querySelector('app-loading-spinner')).toBeNull();
  });

  it('keeps the filters when the chosen start time is reached', () => {
    const screen = render(live(TRIPS));
    screen.tap('.filter__open--from');
    [...document.querySelectorAll<HTMLButtonElement>('.picker__slot')]
      .find((button) => button.textContent!.trim() === '13:30')!
      .click();
    screen.fixture.detectChanges();
    screen.update(live(TRIPS, { query: { from: '2026-12-23T13:30' } }));

    screen.pass(30);

    expect(screen.text()).toContain('werden geladen');
    expect(screen.element.querySelector('.filter__open--from')).not.toBeNull();
  });

  it('keeps the filters when a choice cannot be answered', () => {
    const screen = render(live(TRIPS));
    screen.towards('Südwest');

    // the request for it failed: the old answer is not shown in its place
    screen.update(live(TRIPS, { failed: true }));

    expect(screen.text()).toContain('gerade nicht verfügbar');
    expect(screen.rows()).toHaveLength(0);
    expect(screen.element.querySelector('.filter__clear--direction')).not.toBeNull();
  });

  it('keeps the choice when a station gets a new key, and drops one that is gone', () => {
    const to = (id: string, minutes: number, name: string, key: string) => ({
      ...trip(id, minutes, name),
      destinationStation: key,
    });
    const north = to('n', 30, 'Nordheim', '2');
    const screen = render(live([to('a', 2, 'Bahnhof', '1'), north]));
    screen.towards('Bahnhof');
    expect(screen.asked()).toEqual({ to: '1' });

    const renumbered = [to('a', 2, 'Bahnhof', '7'), to('n', 30, 'Nordheim', '1')];
    screen.update(live(renumbered, { query: { to: '1' } }));
    expect(screen.asked()).toEqual({ to: '7' });

    // an answer with nothing to show says nothing about the stations
    screen.update(live([], { asOf: null, query: { to: '7' } }));
    expect(screen.asked()).toEqual({ to: '7' });

    screen.update(live([to('n', 30, 'Nordheim', '1')], { query: { to: '7' } }));
    expect(screen.asked()).toEqual({});
  });

  it('offers no direction for a single destination', () => {
    const screen = render(live([TRIPS[0]!, TRIPS[2]!]));
    expect(screen.element.querySelector('.filter__open--direction')).toBeNull();
    expect(screen.element.querySelector('.filter__open--from')).not.toBeNull();
  });

  it('keeps the list alone when no trip has a known way', () => {
    const screen = render(live(TRIPS.map((t) => ({ ...t, stops: [] }))));
    expect(screen.element.querySelector('.transit__route')).toBeNull();
    expect(screen.rows()).toHaveLength(3);
  });

  it('says so when only the chosen trip has no known way', () => {
    const screen = render(live([{ ...TRIPS[0]!, stops: [] }, TRIPS[1]!]));
    expect(screen.text()).toContain('Verlauf nicht bekannt');
  });

  it('silently goes back to the timetable after 5 minutes, but a cancelled trip stays so', () => {
    const late = { ...TRIPS[1]!, realtime: true, expected: at(12) };
    const cancelled = { ...TRIPS[2]!, cancelled: true };
    const screen = render(live([late, cancelled], { asOfMinutes: -4 }));
    expect(screen.all('.transit__planned')).toEqual(['13:08', '13:20']);

    screen.pass(1.5);

    expect(screen.all('.transit__time')).toEqual(['in 6 min', 'Fällt aus']);
    expect(screen.element.querySelector('.transit__row--late')).toBeNull();
    expect(screen.text()).not.toContain('Stand');
  });

  it('says loading before the first answer, and never "not available" then', () => {
    const screen = render(LIVE_WAITING);
    expect(screen.text()).toContain('werden geladen');
    expect(screen.text()).toContain('DELFI e.V. / gtfs.de (CC BY 4.0)');
    expect(screen.text()).toContain('Echtzeit: gtfs.de (CC BY-SA 4.0)');
  });

  it('waits, instead of "not available", while the box is still getting the data', () => {
    const before = live([], { asOf: null });
    const screen = render({ ...before, pending: true });
    expect(screen.text()).toContain('werden geladen');

    screen.pass(10);
    expect(screen.text()).toContain('werden geladen');
    expect(screen.text()).not.toContain('nicht verfügbar');

    screen.update(before);
    screen.pass(1);
    expect(screen.text()).toContain('gerade nicht verfügbar');
  });

  it.each([
    ['the request failed', { data: null, receivedAt: null, failed: true }],
    ['there is nothing to show', { data: null, receivedAt: 1, failed: false }],
  ])('says departures are not available when %s', (_, state) => {
    expect(render(state).text()).toContain('gerade nicht verfügbar');
  });

  it('says departures are not available without asOf', () => {
    const screen = render(live(TRIPS, { asOf: null }));
    expect(screen.text()).toContain('gerade nicht verfügbar');
    expect(screen.rows()).toHaveLength(0);
  });

  it('says when nothing is coming', () => {
    expect(render(live([])).text()).toContain('Zurzeit keine Abfahrten.');
  });

  it('does not claim "no departures" once all old ones have left', () => {
    const screen = render(live(TRIPS));
    screen.pass(30);
    expect(screen.text()).toContain('gerade nicht verfügbar');
    expect(screen.text()).not.toContain('keine Abfahrten');
  });

  it.each([
    ['the last request failed', { failed: true }],
    ['the data is old', { asOfMinutes: -6 }],
  ])('does not claim "no departures" when the list is empty and %s', (_, options) => {
    const screen = render(live([], options));
    expect(screen.text()).toContain('gerade nicht verfügbar');
    expect(screen.text()).not.toContain('keine Abfahrten');
  });

  describe('with several stops', () => {
    const at2 = (departure: (typeof TRIPS)[number], stop: string) => ({
      ...departure,
      id: `${departure.id}-${stop}`,
      stop,
      platform: '4',
    });
    const BOTH = [TRIPS[0]!, at2(TRIPS[1]!, 'arkaden')];
    const answer = (trips: ReturnType<typeof trip>[], options: Parameters<typeof live>[1] = {}) =>
      live(trips, { stops: LINES, ...options });

    it('asks for the chosen stops in list order, and for nothing for the default', () => {
      const screen = render(answer(TRIPS), STOPS);
      expect(screen.heading()).toBe('Ortsmitte');
      expect(screen.asked()).toEqual({});

      screen.openStops();
      screen.stopTap('check', 'Klinikum');
      screen.stopTap('check', 'Arkaden');
      expect(screen.asked()).toEqual({ stops: 'ortsmitte,arkaden,klinikum' });
      expect(screen.heading()).toBe('Alle Haltestellen');

      screen.stopTap('check', 'Arkaden');
      expect(screen.heading()).toBe('Ortsmitte, Klinikum');
      // the lines stay while the next answer is on its way or has none
      screen.update(live([], { asOf: null, query: screen.asked() }));
      expect(screen.heading()).toBe('Ortsmitte, Klinikum');
      expect(
        [...document.querySelectorAll('.stops__line')].map((node) => node.textContent),
      ).toEqual(['1', '2', '3']);

      // the name shows only that one, and closes
      screen.stopTap('only', 'Arkaden');
      expect(screen.asked()).toEqual({ stops: 'arkaden' });
      expect(document.querySelector('.stops__popover')).toBeNull();

      screen.openStops();
      screen.stopTap('only', 'Ortsmitte');
      expect(screen.asked()).toEqual({});
    });

    it('keeps the last stop chosen', () => {
      const screen = render(answer(TRIPS), STOPS);
      screen.openStops();

      screen.stopTap('check', 'Ortsmitte');

      expect(screen.asked()).toEqual({});
      expect(screen.heading()).toBe('Ortsmitte');
      expect(document.querySelector('.stops__hint--nudge')).not.toBeNull();
    });

    it('takes all with "Alle Haltestellen", and then goes back to the first', () => {
      const screen = render(answer(TRIPS), STOPS);
      screen.openStops();

      screen.tap('.stops__all');
      expect(screen.asked()).toEqual({ stops: 'ortsmitte,arkaden,klinikum' });

      screen.tap('.stops__all');
      expect(screen.asked()).toEqual({});
      expect(document.querySelector('.stops__popover')).not.toBeNull();
    });

    it('drops a removed stop, and follows the first when none is left', () => {
      const screen = render(answer(TRIPS), STOPS);
      screen.openStops();
      screen.stopTap('only', 'Klinikum');
      screen.openStops();
      screen.stopTap('check', 'Arkaden');
      expect(screen.asked()).toEqual({ stops: 'arkaden,klinikum' });

      screen.store([STOPS[0]!, STOPS[1]!]);
      expect(screen.asked()).toEqual({ stops: 'arkaden' });

      screen.store([STOPS[0]!, STOPS[2]!]);
      expect(screen.asked()).toEqual({});
      expect(screen.heading()).toBe('Ortsmitte');
    });

    it('waits for the content when an answer already follows a new default stop', () => {
      const screen = render(answer(TRIPS), STOPS);
      screen.update(answer([at2(TRIPS[1]!, 'arkaden')]));
      expect(screen.text()).toContain('werden geladen');
      expect(screen.rows()).toHaveLength(0);

      screen.store([STOPS[1]!, STOPS[0]!, STOPS[2]!]);
      screen.pass(0.02);
      expect(screen.heading()).toBe('Arkaden');
      expect(screen.lines()).toEqual(['B']);
    });

    it('does not reopen the list once there are several stops again', () => {
      const screen = render(answer(TRIPS), STOPS);
      screen.openStops();

      screen.store([STOPS[0]!]);
      screen.store(STOPS);

      expect(document.querySelector('.stops__popover')).toBeNull();
    });

    it('keeps direction and start time, and drops a direction the stops do not have', () => {
      const screen = render(answer(TRIPS), STOPS);
      screen.tap('.filter__open--from');
      [...document.querySelectorAll<HTMLButtonElement>('.picker__slot')]
        .find((button) => button.textContent!.trim() === '13:30')!
        .click();
      screen.fixture.detectChanges();
      screen.update(answer(TRIPS, { query: screen.asked() }));
      screen.towards('Südwest');
      const from = '2026-12-23T13:30';
      screen.update(answer([TRIPS[1]!], { query: screen.asked(), destinations: ends(TRIPS) }));

      screen.openStops();
      screen.stopTap('check', 'Arkaden');
      const stops = 'ortsmitte,arkaden';
      expect(screen.asked()).toEqual({ stops, from, to: 'Südwest' });

      screen.update(answer([TRIPS[1]!], { query: screen.asked(), destinations: ends(TRIPS) }));
      expect(screen.asked()).toEqual({ stops, from, to: 'Südwest' });

      // stops without data say nothing about where one can get
      screen.stopTap('only', 'Klinikum');
      screen.update(answer([], { asOf: null, query: screen.asked() }));
      expect(screen.asked()).toEqual({ stops: 'klinikum', from, to: 'Südwest' });

      screen.update(answer([], { query: screen.asked() }));
      expect(screen.asked()).toEqual({ stops: 'klinikum', from });
    });

    it('names the stop in the rows only when several are chosen, in the route always', () => {
      const screen = render(answer([{ ...TRIPS[0]!, platform: '1' } as never]), STOPS);
      expect(screen.meta()).toEqual(['Bus · Steig 1']);
      expect(screen.from()).toBe('ab Ortsmitte · Steig 1, 13:02');
      expect(screen.all('.route__mode')).toEqual(['Bus']);

      screen.openStops();
      screen.stopTap('check', 'Arkaden');
      screen.update(answer(BOTH, { query: screen.asked() }));
      expect(screen.meta()).toEqual(['ab Ortsmitte', 'ab Arkaden · Steig 4']);

      screen.rows()[1]!.click();
      screen.fixture.detectChanges();
      expect(screen.from()).toBe('ab Arkaden · Steig 4, 13:08');

      // another choice starts over with the next to catch
      screen.stopTap('check', 'Klinikum');
      screen.update(answer(BOTH, { query: screen.asked() }));
      expect(screen.rows()[0]!.getAttribute('aria-pressed')).toBe('true');
    });

    it('says in the route when the trip is late or cancelled', () => {
      const late = { ...TRIPS[0]!, realtime: true, expected: at(6) };
      const screen = render(answer([late]));
      expect(screen.from()).toBe('ab Ortsmitte, 13:02 13:06');

      screen.update(answer([{ ...TRIPS[0]!, cancelled: true }]));
      expect(screen.from()).toBe('ab Ortsmitte, fällt aus');
    });
  });
});
