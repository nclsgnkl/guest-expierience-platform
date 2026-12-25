import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, UrlSegment, type Navigation } from '@angular/router';
import { provideIcons } from '@ng-icons/core';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DeviceTokenStore } from '../../core/api/device-token.store';
import { provideGuestApi } from '../../core/api/provide-guest-api';
import { PropertyContentService } from '../../core/content/property-content.service';
import { GuestDataService, type ConnectionState } from '../../core/guest/guest-data.service';
import {
  LIVE_INTERVAL_MS,
  LIVE_RETRY_MS,
  LIVE_TIMEOUT_MS,
} from '../../core/guest/guest-live.service';
import { ModuleDataStore, contentKey } from '../../core/guest/module-data.store';
import { HomeReturnService } from '../../core/home-return/home-return.service';
import { REGISTERED_ICONS } from '../../core/icons/registered-icons';
import { jumpWith } from '../../core/modules/jump';
import { GUEST_MODULES } from '../../core/modules/module-api';
import { PREFERENCE_GATEWAY } from '../../core/preferences/preference-gateway';
import { SectionHostComponent } from '../../features/section-host/section-host.component';
import { TRANSIT_MODULE } from './transit.definition';

/** The section as the guest opens it, with the answers of the box. */
const URL = '/api/guest/modules/transit/data';
const CORE_LOADING = 'Wird geladen …';
const OWN_LOADING = 'Abfahrten werden geladen …';
const CORE_UNAVAILABLE = 'Sobald es wieder geht';

const A = { key: 'a', name: 'Ortsmitte' };
const B = { key: 'b', name: 'Arkaden' };

/** An answer for `chosen`, where the stops in `served` have data. */
function answerOf(chosen: string, served: string[], loading = false, first = 5) {
  const now = Date.now();
  const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
  const known = served.includes(chosen);
  return {
    serverTime: at(0),
    loading,
    asOf: known ? at(0) : null,
    timeZone: known ? 'Europe/Berlin' : null,
    stops: ['a', 'b'].map((key) => ({ key, lines: served.includes(key) ? ['19'] : null })),
    departures: known
      ? ['Nordheim', 'Südwest'].map((destination, i) => ({
          id: `${chosen}-${i}`,
          stop: chosen,
          line: `${chosen}${i}`,
          mode: 'BUS',
          destination,
          destinationStation: destination,
          scheduled: at(first + i),
          expected: at(first + i),
          realtime: false,
          cancelled: false,
          stops: [],
        }))
      : [],
    destinations: known
      ? ['Nordheim', 'Südwest'].map((name) => ({ station: name, names: [name] }))
      : [],
  };
}

describe('the departures section while data is missing', () => {
  const connection = signal<ConnectionState>('ONLINE');
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    connection.set('ONLINE');
    TestBed.resetTestingModule();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    TestBed.inject(DeviceTokenStore).clear();
  });

  /** `jump` is what a widget handed over. */
  async function open(stored = [A, B], jump: object | null = null) {
    TestBed.resetTestingModule();
    const stops = signal(stored);
    let boxUp = connection() === 'ONLINE';
    const check = async () => connection.set(boxUp ? 'ONLINE' : 'STALE');
    const section = () => ({
      id: 'transit',
      label: 'Abfahrten',
      icon: 'phosphorBus',
      route: '/transit',
      module: TRANSIT_MODULE.resolve({ stops: stops() }, (text) => text['de']!),
    });
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideGuestApi(),
        provideHttpClientTesting(),
        provideIcons(REGISTERED_ICONS),
        { provide: HomeReturnService, useValue: {} },
        { provide: GUEST_MODULES, useValue: [TRANSIT_MODULE] },
        { provide: GuestDataService, useValue: { connection, refresh: check } },
        {
          provide: PropertyContentService,
          useValue: {
            property: () => ({ menuItems: [section()], settings: { ...section(), route: '/x' } }),
            moduleContent: () => ({ stops: stops() }),
          },
        },
        {
          provide: PREFERENCE_GATEWAY,
          useValue: { load: () => Promise.resolve(null) },
        },
        { provide: ActivatedRoute, useValue: { url: of([new UrlSegment('transit', {})]) } },
      ],
    });
    TestBed.inject(DeviceTokenStore).set('token');
    const admit = () =>
      TestBed.inject(ModuleDataStore).admit(
        'anna',
        new Map([['transit', contentKey({ stops: stops() })]]),
      );
    admit();
    http = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(Router), 'currentNavigation').mockReturnValue({
      extras: jumpWith({
        params: jump,
        from: null,
        epoch: TestBed.inject(ModuleDataStore).epoch(),
      }),
    } as Navigation);
    const fixture = TestBed.createComponent(SectionHostComponent);
    const element = fixture.nativeElement as HTMLElement;
    const pass = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      fixture.detectChanges();
    };
    fixture.detectChanges();
    await pass(0);
    return {
      pass,
      text: () => element.textContent!,
      lines: () => [...element.querySelectorAll('.transit__line')].map((node) => node.textContent),
      async answer(body: object, filter = '') {
        http.expectOne(URL + filter).flush(body);
        await pass(0);
      },
      async fail() {
        http.expectOne((request) => request.url === URL).error(new ProgressEvent('error'));
        await pass(0);
      },
      async tap(selector: string, text = '') {
        [...document.querySelectorAll<HTMLElement>(selector)]
          .find((node) => node.textContent!.includes(text))!
          .click();
        await pass(0);
      },
      async store(next: typeof stored) {
        stops.set(next);
        admit();
        await pass(0);
      },
      /** The box is gone: what was asked last gets no answer. */
      async lose() {
        boxUp = false;
        for (const request of http.match((request) => request.url === URL)) {
          request.error(new ProgressEvent('error'));
        }
        await check();
        await pass(0);
        await pass(0);
      },
      async back() {
        boxUp = true;
        await check();
        await pass(0);
      },
      leave: () => fixture.destroy(),
      element,
      disabled: (selector: string) =>
        [...document.querySelectorAll<HTMLButtonElement>(selector)].map((node) => node.disabled),
    };
  }

  it('loads for as long as the box does, then shows the departures', async () => {
    const screen = await open();
    for (let i = 0; i < 30; i++) {
      await screen.answer(answerOf('a', [], true));
      expect(screen.text()).toContain(CORE_LOADING);
      await screen.pass(LIVE_RETRY_MS);
    }

    await screen.answer(answerOf('a', ['a', 'b']));

    expect(screen.lines()).toEqual(['a0', 'a1']);
  });

  it('says "not available" once the load has failed, and shows a later success', async () => {
    const screen = await open();
    await screen.answer(answerOf('a', [], true));
    await screen.pass(LIVE_RETRY_MS);
    await screen.answer(answerOf('a', []));
    expect(screen.text()).toContain(CORE_UNAVAILABLE);

    await screen.pass(LIVE_INTERVAL_MS);
    await screen.answer(answerOf('a', ['a']));
    expect(screen.lines()).toEqual(['a0', 'a1']);
  });

  it('gives up after 10 s without an answer, asks on and recovers', async () => {
    const screen = await open();
    http.expectOne(URL); // never answered
    await screen.pass(LIVE_TIMEOUT_MS - 1);
    expect(screen.text()).toContain(CORE_LOADING);
    await screen.pass(1);
    expect(screen.text()).toContain(CORE_UNAVAILABLE);

    await screen.pass(LIVE_INTERVAL_MS);
    expect(screen.text()).toContain(CORE_UNAVAILABLE);
    await screen.answer(answerOf('a', ['a']));
    expect(screen.lines()).toEqual(['a0', 'a1']);
  });

  it('keeps the departures through a failure', async () => {
    const screen = await open();
    await screen.answer(answerOf('a', ['a']));
    await screen.pass(LIVE_INTERVAL_MS);
    await screen.fail();

    expect(screen.lines()).toEqual(['a0', 'a1']);
  });

  it('stays usable when a filter gets no answer', async () => {
    const screen = await open();
    await screen.answer(answerOf('a', ['a']));
    await screen.tap('.filter__open--direction');
    await screen.tap('.filter__option', 'Südwest');
    expect(screen.text()).toContain(OWN_LOADING);

    await screen.fail();
    await screen.pass(1_000);
    expect(screen.text()).toContain('Abfahrten gerade nicht verfügbar');
    expect(screen.text()).not.toContain(CORE_UNAVAILABLE);

    await screen.tap('.filter__clear--direction');
    await screen.answer(answerOf('a', ['a']));
    expect(screen.lines()).toEqual(['a0', 'a1']);
  });

  it('lets the guest go to a stop with data while the first one still loads', async () => {
    const screen = await open();
    await screen.answer(answerOf('a', ['b'], true));
    await screen.pass(1_000);
    expect(screen.text()).toContain(OWN_LOADING);

    await screen.tap('.stops__switch');
    await screen.tap('.stops__only', 'Arkaden');
    await screen.answer(answerOf('b', ['b'], true), '?filter=stops%3Ab');

    expect(screen.lines()).toEqual(['b0', 'b1']);
  });

  it('tells apart what loads and what is not available for the chosen stop', async () => {
    const screen = await open();
    await screen.answer(answerOf('a', ['b'], true));
    await screen.pass(LIVE_RETRY_MS);
    expect(screen.text()).toContain(OWN_LOADING);

    await screen.answer(answerOf('a', ['b']));
    expect(screen.text()).toContain('Abfahrten gerade nicht verfügbar');
  });

  it('does not go back to the loading screen when the stops change', async () => {
    const screen = await open();
    await screen.answer(answerOf('a', ['a']));

    await screen.store([B, A]);
    expect(screen.text()).not.toContain(CORE_LOADING);
    expect(screen.text()).toContain(OWN_LOADING);
    await screen.answer(answerOf('b', [], true));
    await screen.pass(LIVE_RETRY_MS);
    expect(screen.text()).not.toContain(CORE_LOADING);

    await screen.answer(answerOf('b', ['b']));
    expect(screen.lines()).toEqual(['b0', 'b1']);
  });

  describe('opened from the widget', () => {
    const ONLY_B = '?filter=stops%3Ab';
    const both = (chosen: string) => answerOf(chosen, ['a', 'b']);
    const fromWidget = (jump: object) => open([A, B], jump);

    it('begins with the stop of the widget, never showing the departures of the first', async () => {
      const first = await open();
      await first.answer(both('a'));
      first.leave();

      // those of the first stop are kept, and asked for again
      const screen = await fromWidget({ stops: ['b'] });
      expect(screen.lines()).toEqual([]);
      for (const request of http.match(URL)) {
        request.flush(both('a'));
      }
      await screen.pass(0);
      expect(screen.lines()).toEqual([]);

      await screen.answer(both('b'), ONLY_B);
      await screen.pass(1_000);
      expect(screen.lines()).toEqual(['b0', 'b1']);
      expect(screen.element.querySelector('.transit')!.textContent).toContain('Arkaden');
    });

    it.each([
      ['a stop that is gone', { stops: ['old'] }],
      ['the first stop', { stops: ['a'] }],
      ['nothing it can use', { stop: 7 }],
    ])('begins with the first after %s', async (_, jump) => {
      const screen = await fromWidget(jump);
      await screen.answer(both('a'));
      expect(screen.lines()).toEqual(['a0', 'a1']);
    });

    it('shows the basic view without the box', async () => {
      const first = await open();
      await first.answer(both('a'));
      first.leave();
      connection.set('STALE');

      const screen = await fromWidget({ stops: ['b'] });
      expect(screen.lines()).toEqual(['a0', 'a1']);
    });

    it('begins with the first when it is opened again by itself', async () => {
      const screen = await fromWidget({ stops: ['b'] });
      screen.leave();
      http.match(() => true);
      const again = await open();
      await again.answer(both('a'));
      expect(again.lines()).toEqual(['a0', 'a1']);
    });
  });

  describe('with the filter by line', () => {
    const NAMES = { a: ['19', 'RE 1:a, b+c'], b: ['7', '19'] };
    /** An answer for `chosen` where both stops have two lines; only of `line`. */
    const withLines = (chosen: 'a' | 'b', line?: string) => {
      const answer = answerOf(chosen, ['a', 'b']);
      const all = answer.departures.map((trip, i) => ({ ...trip, line: NAMES[chosen][i]! }));
      return {
        ...answer,
        stops: [
          { key: 'a', lines: NAMES.a },
          { key: 'b', lines: NAMES.b },
        ],
        departures: all.filter((trip) => line === undefined || trip.line === line),
      };
    };
    async function pick(screen: Awaited<ReturnType<typeof open>>, line: string) {
      await screen.tap('.filter__open--line');
      await screen.tap('.filter__option', line);
    }
    const asked = () => http.expectOne((request) => request.url === URL);

    it('sends the name as it came, and starts without it the next time', async () => {
      const screen = await open();
      await screen.answer(withLines('a'));
      await pick(screen, 'RE 1');
      const request = asked();
      expect(
        new URLSearchParams(request.request.urlWithParams.split('?')[1]).getAll('filter'),
      ).toEqual(['line:RE 1:a, b+c']);
      request.flush(withLines('a', 'RE 1:a, b+c'));
      await screen.pass(0);
      expect(screen.lines()).toEqual(['RE 1:a, b+c']);
      screen.leave();

      const again = await open();
      expect(again.element.querySelector('.filter__clear')).toBeNull();
      await again.answer(withLines('a'));
      expect(again.lines()).toHaveLength(2);
    });

    it('is locked without the box, and removable to the basic view', async () => {
      const screen = await open();
      await screen.answer(withLines('a'));
      await pick(screen, '19');
      asked().flush(withLines('a', '19'));
      await screen.pass(0);
      await screen.lose();
      expect(screen.lines()).toEqual(['19']);
      expect(screen.disabled('.filter__open--line, .filter__clear--line')).toEqual([true, false]);

      await screen.tap('.filter__clear--line');
      expect(screen.lines()).toEqual(NAMES.a);
      expect(screen.element.querySelector('.filter__clear')).toBeNull();
    });

    it('stays without the box when another choice would be left', async () => {
      const screen = await open();
      await screen.answer(withLines('a'));
      await pick(screen, '19');
      asked().flush(withLines('a', '19'));
      await screen.pass(0);
      await screen.tap('.filter__open--direction');
      await screen.tap('.filter__option', 'Nordheim');
      asked().flush(withLines('a', '19'));
      await screen.pass(0);

      await screen.lose();
      expect(screen.disabled('.filter__clear')).toEqual([true, true]);
    });

    it('goes back to the line before when a new one stays without an answer', async () => {
      const screen = await open();
      await screen.answer(withLines('a'));
      await pick(screen, '19');
      asked().flush(withLines('a', '19'));
      await screen.pass(0);
      await pick(screen, 'RE 1');

      await screen.lose();
      expect(screen.lines()).toEqual(['19']);
      expect(screen.element.querySelector('.filter__chosen')!.textContent).toBe('19');
    });

    it.each([
      ['a line it does not have', '7', false],
      ['a line it has', '19', true],
    ])('reaches the first stop without the box from %s', async (_, line, locked) => {
      const screen = await open();
      await screen.answer(withLines('a'));
      await screen.tap('.stops__switch');
      await screen.tap('.stops__only', 'Arkaden');
      asked().flush(withLines('b'));
      await screen.pass(0);
      await pick(screen, line);
      asked().flush(withLines('b', line));
      await screen.pass(0);

      await screen.lose();
      expect(screen.disabled('.stops__switch')).toEqual([locked]);
      if (!locked) {
        await screen.tap('.stops__switch');
        await screen.tap('.stops__only', 'Ortsmitte');
        expect(screen.lines()).toEqual(NAMES.a);
      }
    });
  });

  describe('without the box', () => {
    const TO_NORTH = '?filter=to%3ANordheim';
    const toNorth = () => {
      const answer = answerOf('a', ['a', 'b']);
      return { ...answer, departures: answer.departures.slice(0, 1) };
    };
    async function towardsNorth(screen: Awaited<ReturnType<typeof open>>) {
      await screen.tap('.filter__open--direction');
      await screen.tap('.filter__option', 'Nordheim');
    }

    it('keeps the departures until the last has left, without a notice of its own', async () => {
      const screen = await open();
      await screen.answer(answerOf('a', ['a', 'b'], false, 4));
      await screen.lose();
      expect(screen.lines()).toEqual(['a0', 'a1']);
      expect(screen.element.querySelector('.transit')!.textContent).not.toContain('Stand');

      await screen.pass(4.75 * 60_000);
      expect(screen.lines()).toEqual(['a1']);

      await screen.pass(2 * 60_000);
      expect(screen.text()).toContain('Abfahrten gerade nicht verfügbar');
      expect(screen.text()).not.toContain('Zurzeit keine Abfahrten');
    });

    it('locks what needs the box, and frees it again with everything in place', async () => {
      const screen = await open();
      await screen.answer(answerOf('a', ['a', 'b']));
      await screen.tap('.transit__row', 'a1');
      const list = screen.element.querySelector('.transit__list')!;
      const controls = '.stops__switch, .filter__open';
      expect(screen.disabled(controls)).toEqual([false, false, false]);

      await screen.lose();
      expect(screen.disabled(controls)).toEqual([true, true, true]);
      expect(screen.disabled('.transit__row')).toEqual([false, false]);

      await screen.back();
      expect(screen.disabled(controls)).toEqual([false, false, false]);
      expect(screen.text()).not.toContain(OWN_LOADING);
      await screen.answer(answerOf('a', ['a', 'b']));
      expect(screen.element.querySelector('.transit__list')).toBe(list);
      expect(screen.element.querySelector('[aria-pressed="true"]')!.textContent).toContain('a1');
    });

    it('locks nothing when only the module fails', async () => {
      const screen = await open();
      await screen.answer(answerOf('a', ['a', 'b']));
      await screen.pass(LIVE_INTERVAL_MS);
      await screen.fail();

      expect(screen.lines()).toEqual(['a0', 'a1']);
      expect(screen.disabled('.stops__switch, .filter__open')).toEqual([false, false, false]);
    });

    it('keeps a filter, and lets it go to the basic view', async () => {
      const screen = await open();
      await screen.answer(answerOf('a', ['a', 'b']));
      await towardsNorth(screen);
      await screen.answer(toNorth(), TO_NORTH);
      await screen.lose();
      expect(screen.lines()).toEqual(['a0']);
      expect(screen.disabled('.filter__open, .filter__clear')).toEqual([true, false, true]);

      await screen.tap('.filter__clear--direction');
      expect(screen.lines()).toEqual(['a0', 'a1']);
      expect(screen.text()).not.toContain(OWN_LOADING);
    });

    it('keeps two filters: removing one would need the box', async () => {
      const screen = await open();
      await screen.answer(answerOf('a', ['a', 'b']));
      await towardsNorth(screen);
      await screen.answer(toNorth(), TO_NORTH);
      await screen.tap('.filter__open--from');
      await screen.tap('.picker__days .picker__day', 'Morgen');
      await screen.tap('.picker__slot', '08:00');
      http.expectOne((request) => request.url === URL).flush(toNorth());
      await screen.pass(0);

      await screen.lose();
      expect(screen.disabled('.filter__clear')).toEqual([true, true]);
    });

    it('returns to the choice before when the new one stays without an answer', async () => {
      const screen = await open();
      await screen.answer(answerOf('a', ['a', 'b']));
      await towardsNorth(screen);
      expect(screen.text()).toContain(OWN_LOADING);

      await screen.lose();
      expect(screen.lines()).toEqual(['a0', 'a1']);
      expect(screen.element.querySelector('.filter__clear')).toBeNull();
      expect(screen.text()).not.toContain('nicht verfügbar');
    });

    it('offers only the first stop while another one is chosen', async () => {
      const screen = await open();
      await screen.answer(answerOf('a', ['a', 'b']));
      await screen.tap('.stops__switch');
      await screen.tap('.stops__only', 'Arkaden');
      await screen.answer(answerOf('b', ['a', 'b']), '?filter=stops%3Ab');
      await screen.lose();

      await screen.tap('.stops__switch');
      // all of them; per stop its box and its name: a added, only a, b removed, only b
      expect(screen.disabled('.stops__all, .stops__option button')).toEqual([
        true,
        true,
        false,
        false,
        false,
      ]);
      await screen.tap('.stops__only', 'Ortsmitte');
      expect(screen.lines()).toEqual(['a0', 'a1']);
      expect(screen.disabled('.stops__switch')).toEqual([true]);
    });

    it('does not ask anew when the chosen start time is reached', async () => {
      vi.setSystemTime(Date.parse('2026-12-23T12:20:00Z'));
      const screen = await open();
      await screen.answer(answerOf('a', ['a', 'b']));
      await screen.tap('.filter__open--from');
      await screen.tap('.picker__slot', '13:30');
      http.expectOne((request) => request.url === URL).flush(answerOf('a', ['a', 'b'], false, 15));
      await screen.pass(0);
      await screen.lose();

      await screen.pass(12 * 60_000);
      http.match(() => true);
      expect(screen.lines()).toEqual(['a0', 'a1']);
      expect(screen.text()).toContain('Ab heute, 13:30');
    });

    it('shows them at once on returning and after a reload', async () => {
      const first = await open();
      await first.answer(answerOf('a', ['a', 'b']));
      await first.lose();
      first.leave();

      const reloaded = await open();
      expect(reloaded.lines()).toEqual(['a0', 'a1']);
      expect(reloaded.disabled('.filter__open')).toEqual([true, true]);
      await reloaded.back();
      http
        .match((request) => request.url === URL)
        .at(-1)!
        .flush(answerOf('a', ['a', 'b']));
      await reloaded.pass(0);
      expect(reloaded.text()).not.toContain(CORE_LOADING);
      expect(reloaded.disabled('.filter__open')).toEqual([false, false]);
    });

    it('says "not available" when the section was never open before', async () => {
      connection.set('STALE');
      const screen = await open();
      await screen.fail();
      expect(screen.text()).toContain(CORE_UNAVAILABLE);
    });
  });
});
