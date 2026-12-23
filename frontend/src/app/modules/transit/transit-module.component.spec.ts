import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LIVE_WAITING, type LiveState } from '../../core/modules/module-api';
import { TransitModuleComponent } from './transit-module.component';
import { TRANSIT_LIVE, TRANSIT_MODULE } from './transit.definition';

/** The server's clock: 13:00 at the stop. */
const SERVER = Date.parse('2026-12-23T12:00:00Z');
const at = (minutes: number) => new Date(SERVER + minutes * 60_000).toISOString();

const trip = (id: string, minutes: number, destination: string, ...stops: string[]) => ({
  id,
  line: id.toUpperCase(),
  mode: 'BUS',
  destination,
  scheduled: at(minutes),
  expected: at(minutes),
  realtime: false,
  cancelled: false,
  endsEarly: false,
  stops: stops.map((name) => ({ name, scheduled: at(minutes + 10), time: at(minutes + 10) })),
});

const TRIPS = [
  trip('a', 2, 'Nordheim', 'Arkaden', 'Nordheim'),
  trip('b', 8, 'Südwest', 'Klinikum', 'Südwest'),
  trip('c', 20, 'Nordheim', 'Nordheim'),
];

/** An answer as the service holds it, received now on a device that is 7 min slow. */
function live(
  departures: object[],
  { asOfMinutes = -1, failed = false, asOf = at(asOfMinutes) as string | null } = {},
): LiveState {
  const data = TRANSIT_LIVE.parse({
    serverTime: at(0),
    asOf,
    timeZone: 'Europe/Berlin',
    departures,
  });
  return { data, receivedAt: Date.now(), failed };
}

describe('TransitModuleComponent', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(SERVER - 7 * 60_000);
    TestBed.resetTestingModule();
  });

  afterEach(() => vi.useRealTimers());

  function render(state: LiveState) {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(TransitModuleComponent);
    const screen = TRANSIT_MODULE.resolve({ stopName: 'Ortsmitte' }, (value) => value['de']!);
    fixture.componentRef.setInput('content', screen);
    fixture.componentRef.setInput('live', state);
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
      chips: () => [...element.querySelectorAll<HTMLButtonElement>('.transit__chip')],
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
    const route = () => screen.all('.transit__call-name');
    expect(screen.all('.transit__time')[0]).toBe('Fällt aus');
    expect(route()).toEqual(['Klinikum', 'Südwest']);

    screen.rows()[2]!.click();
    screen.fixture.detectChanges();
    expect(route()).toEqual(['Nordheim']);
    expect(screen.rows()[2]!.getAttribute('aria-pressed')).toBe('true');

    screen.update(live([TRIPS[1]!]));
    expect(route()).toEqual(['Klinikum', 'Südwest']);
  });

  it('says "pünktlich" only with realtime, and not from an old answer', () => {
    const trips = [{ ...TRIPS[0]!, realtime: true }, TRIPS[1]!];
    const screen = render(live(trips));
    expect(screen.all('.transit__on-time')).toEqual(['pünktlich']);
    expect(screen.rows()[0]!.textContent).toContain('pünktlich');

    screen.update(live(trips, { failed: true }));
    expect(screen.text()).not.toContain('pünktlich');
  });

  it('says "früher" in list, way and arrival, and lets the bus go at its expected time', () => {
    const early = {
      ...TRIPS[1]!,
      realtime: true,
      scheduled: at(8),
      expected: at(4),
      stops: [
        { name: 'Klinikum', scheduled: at(12), time: at(9) },
        { name: 'Südwest', scheduled: at(18), time: at(14) },
      ],
    };
    const screen = render(live([early, TRIPS[0]!, TRIPS[2]!]));
    const row = () => screen.element.querySelector('.transit__row--early');

    expect(row()!.querySelector('.transit__when')!.textContent).toMatch(/früher\s*13:08\s*13:04/);
    expect(screen.all('.transit__call-early')).toEqual(['früher', 'früher']);
    expect(screen.all('.transit__call-planned')).toEqual(['13:12', '13:18']);

    screen.chips()[2]!.click();
    screen.fixture.detectChanges();
    expect(row()!.querySelector('.transit__meta')!.textContent).toMatch(
      /Bus\s*·\s*Ankunft 13:14\s*13:18\s*früher/,
    );

    screen.pass(5);
    expect(screen.lines()).toEqual(['C']);
  });

  it('filters by destination and marks where the guest wants to go', () => {
    const screen = render(live(TRIPS));
    expect(screen.chips().map((chip) => chip.textContent!.trim())).toEqual([
      'Alle',
      'Nordheim',
      'Südwest',
    ]);

    screen.chips()[2]!.click();
    screen.fixture.detectChanges();

    expect(screen.lines()).toEqual(['B']);
    expect(screen.all('.transit__call--sought .transit__call-name')).toEqual(['Südwest']);
    expect(screen.all('.transit__meta').map((meta) => meta.replace(/\s+/g, ' '))).toEqual([
      'Bus · Ankunft 13:18',
    ]);
  });

  it('returns to "all" for good when the chosen destination is gone', () => {
    const screen = render(live(TRIPS));
    screen.chips()[2]!.click();
    screen.fixture.detectChanges();

    screen.pass(10);
    expect(screen.lines()).toEqual(['C']);
    screen.update(live(TRIPS));

    expect(screen.chips()).toHaveLength(3);
    expect(screen.chips()[0]!.getAttribute('aria-pressed')).toBe('true');
  });

  it('offers no filter for a single destination', () => {
    expect(render(live([TRIPS[0]!, TRIPS[2]!])).chips()).toHaveLength(0);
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

  it('warns of data older than 5 minutes, with its time at the stop', () => {
    const screen = render(live(TRIPS, { asOfMinutes: -4 }));
    expect(screen.text()).not.toContain('möglicherweise');

    screen.pass(1.5);

    expect(screen.text()).toContain('Stand 12:56 – möglicherweise nicht aktuell');
    expect(screen.rows()).toHaveLength(3);
  });

  it('warns at once when the last request failed', () => {
    const screen = render(live(TRIPS, { failed: true }));
    expect(screen.text()).toContain('Stand 12:59 – möglicherweise nicht aktuell');
  });

  it('says loading before the first answer, and never "not available" then', () => {
    const screen = render(LIVE_WAITING);
    expect(screen.text()).toContain('werden geladen');
    expect(screen.text()).toContain('DELFI e.V. / gtfs.de (CC BY 4.0)');
    expect(screen.text()).toContain('Echtzeit: gtfs.de (CC BY-SA 4.0)');
  });

  it.each([
    ['the request failed', { data: null, receivedAt: null, failed: true }],
    ['there is nothing to show', { data: null, receivedAt: 1, failed: false }],
  ])('says departures are not available when %s', (_, state) => {
    expect(render(state).text()).toContain('gerade nicht verfügbar');
  });

  it.each([
    ['without asOf', { asOf: null }],
    ['with data older than 12 hours', { asOfMinutes: -12 * 60 - 1 }],
  ])('says departures are not available %s', (_, options) => {
    const screen = render(live(TRIPS, options));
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
});
