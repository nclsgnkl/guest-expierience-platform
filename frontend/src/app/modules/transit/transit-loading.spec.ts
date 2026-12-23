import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, UrlSegment } from '@angular/router';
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
function answerOf(chosen: string, served: string[], loading = false) {
  const now = Date.now();
  const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
  const known = served.includes(chosen);
  return {
    serverTime: at(0),
    loading,
    asOf: known ? at(0) : null,
    timeZone: known ? 'Europe/Berlin' : null,
    stops: ['a', 'b'].map((key) => ({ key, lines: served.includes(key) ? ['19'] : [] })),
    departures: known
      ? ['Nordheim', 'Südwest'].map((destination, i) => ({
          id: `${chosen}-${i}`,
          stop: chosen,
          line: `${chosen}${i}`,
          mode: 'BUS',
          destination,
          destinationStation: destination,
          scheduled: at(5 + i),
          expected: at(5 + i),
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
    vi.useRealTimers();
    TestBed.inject(DeviceTokenStore).clear();
  });

  async function open(stored = [A, B]) {
    TestBed.resetTestingModule();
    const stops = signal(stored);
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
        { provide: GuestDataService, useValue: { connection, refresh: () => Promise.resolve() } },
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
});
