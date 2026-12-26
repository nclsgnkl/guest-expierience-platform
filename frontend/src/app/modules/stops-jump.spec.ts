import { Location } from '@angular/common';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideIcons } from '@ng-icons/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PropertyContentService } from '../core/content/property-content.service';
import { GuestAssetService } from '../core/guest/guest-asset.service';
import { GuestLiveService } from '../core/guest/guest-live.service';
import { ModuleDataStore } from '../core/guest/module-data.store';
import { HomeReturnService } from '../core/home-return/home-return.service';
import { REGISTERED_ICONS } from '../core/icons/registered-icons';
import { jumpWith } from '../core/modules/jump';
import { GUEST_MODULES, type LiveState } from '../core/modules/module-api';
import { PREFERENCE_GATEWAY } from '../core/preferences/preference-gateway';
import { SectionHostComponent } from '../features/section-host/section-host.component';
import { TRANSIT_LIVE, TRANSIT_MODULE } from './transit/transit.definition';
import { SURROUNDINGS_LIVE, SURROUNDINGS_MODULE } from './surroundings/surroundings.definition';

/** From the stops of the departures to the surroundings and back, over the browser's real history. */
const NAMES = { a: 'Ortsmitte', b: 'Arkaden', c: 'Bahnhof' };
type Key = keyof typeof NAMES;

const german = <T>(text: Record<string, T>) => text['de']!;
const TRANSIT = {
  stops: Object.entries(NAMES).map(([key, name]) => ({ key, name })),
};
const SURROUNDINGS = {
  position: { lat: 49, lon: 12 },
  mapVersion: null,
  signature: {},
  extras: { inn: { recommended: true } },
};

const board = (lines = ['1']): LiveState => ({
  data: TRANSIT_LIVE.parse({
    serverTime: new Date().toISOString(),
    loading: false,
    asOf: new Date().toISOString(),
    timeZone: 'Europe/Berlin',
    stops: Object.keys(NAMES).map((key) => ({ key, lines })),
    departures: [],
    destinations: [],
  }),
  receivedAt: Date.now(),
  failed: false,
});

const WAY = {
  points: ['Nord', 'Arkaden', 'Süd'].map((name) => ({ name, lat: 49, lon: 12 })),
  here: 1,
  legs: [],
  ends: [0, 2],
  varies: false,
};
function around(
  stops: readonly Key[],
  state: Partial<LiveState> = {},
  places = ['inn', 'market'],
): LiveState {
  const at = { lat: 49, lon: 12, distance: 100 };
  return {
    data: SURROUNDINGS_LIVE.parse({
      timeZone: 'Europe/Berlin',
      places: [
        { ...at, id: 'inn', name: 'Gasthof', category: 'restaurants' },
        { ...at, id: 'market', name: 'Markt', category: 'shopping' },
      ].filter(({ id }) => places.includes(id)),
      stops: stops.map((id) => ({ ...at, id, name: NAMES[id], kind: 'bus', lines: ['1'] })),
      route: WAY,
    }),
    receivedAt: Date.now(),
    failed: false,
    ...state,
  };
}
const HOUR_AGO = () => Date.now() - 3_600_000;

describe('jumps between the departures and the surroundings', () => {
  const surroundings = signal(around(['a', 'b', 'c']));
  const departures = signal(board());
  const active = signal<Record<string, object | null>>({});
  const epoch = signal(1);
  let harness: RouterTestingHarness;
  let router: Router;

  beforeEach(async () => {
    surroundings.set(around(['a', 'b', 'c']));
    departures.set(board());
    active.set({
      transit: TRANSIT_MODULE.resolve(TRANSIT_MODULE.parse(TRANSIT, 'de')!, german),
      surroundings: SURROUNDINGS_MODULE.resolve(
        SURROUNDINGS_MODULE.parse(SURROUNDINGS, 'de')!,
        german,
      ),
    });
    epoch.set(1);
    const item = (id: string, module: object | null) => ({
      id,
      label: id,
      icon: 'phosphorCircle',
      route: `/${id}`,
      module,
    });
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideIcons(REGISTERED_ICONS),
        provideRouter([{ path: ':sectionKey', component: SectionHostComponent }]),
        { provide: GUEST_MODULES, useValue: [TRANSIT_MODULE, SURROUNDINGS_MODULE] },
        {
          provide: PropertyContentService,
          useValue: {
            property: () => ({
              menuItems: Object.entries(active()).map(([id, module]) => item(id, module)),
              settings: item('settings', null),
            }),
            moduleContent: () => ({}),
          },
        },
        { provide: ModuleDataStore, useValue: { epoch } },
        {
          provide: GuestLiveService,
          useValue: {
            epoch,
            open: (key: string) => {
              const query = signal({});
              const live = key === 'transit' ? departures : surroundings;
              return {
                state: () => ({ ...live(), query: query() }),
                narrow: (next: object) => live().offline || query.set(next),
                close: () => undefined,
              };
            },
          },
        },
        {
          provide: GuestAssetService,
          useValue: { use: () => ({ url: signal(null), release: () => undefined }) },
        },
        { provide: HomeReturnService, useValue: {} },
        { provide: PREFERENCE_GATEWAY, useValue: { load: () => Promise.resolve(null) } },
      ],
    });
    harness = await RouterTestingHarness.create('/surroundings');
    router = TestBed.inject(Router);
    router.setUpLocationChangeListener();
  });

  const root = () => harness.fixture.nativeElement as HTMLElement;
  const settle = () => harness.fixture.whenStable();
  const button = (label: string) =>
    [...root().querySelectorAll('button')].find((it) => it.textContent!.trim() === label);
  const said = (selector: string) =>
    root().querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim() ?? null;

  async function tap(element: HTMLElement | undefined, url = router.url) {
    expect(element).toBeDefined();
    element!.click();
    await vi.waitFor(() => expect(router.url).toBe(url));
    await settle();
  }
  const toDepartures = () => tap(button('Abfahrten ansehen'), '/transit');
  const toSurroundings = () => tap(button('In der Umgebung zeigen'), '/surroundings');
  const back = (url: string) => tap(button('Zurück'), url);
  const visit = async (url: string) => {
    await harness.navigateByUrl(url);
    await settle();
  };
  /** In the surroundings. */
  const choose = (filter: string) =>
    tap(
      [...root().querySelectorAll<HTMLElement>('.surroundings__filter')].find((it) =>
        it.textContent!.includes(filter),
      ),
    );
  const open = (name: string) =>
    tap(
      [...root().querySelectorAll<HTMLElement>('.list__row')].find((it) =>
        it.textContent!.includes(name),
      ),
    );
  const filters = () =>
    [...root().querySelectorAll('.surroundings__filter[aria-pressed=true]')].map((it) =>
      it.textContent!.trim(),
    );
  const place = () => said('app-surroundings-place h2');
  const chosenStops = () => said('.stops__name');
  const chosenLine = () => said('.filter__chosen');

  /** Opens the departures for these stops, as if the guest had chosen them there. */
  async function departuresOf(...stops: string[]) {
    await router.navigateByUrl(
      '/transit',
      jumpWith({ params: { stops }, from: null, epoch: epoch() }),
    );
    await settle();
  }
  const usual = () => {
    expect(place()).toBeNull();
    expect(filters()).toEqual(['Alle']);
  };

  it('shows the departures of a stop, and comes back to it with the same filters', async () => {
    await choose('Einkaufen');
    await choose('Bus & Bahn');
    await open('Arkaden');
    await toDepartures();
    expect(chosenStops()).toBe('Arkaden');
    expect(chosenLine()).toBeNull();

    await back('/surroundings');
    expect(place()).toBe('Arkaden');
    expect(filters()).toEqual(['Einkaufen', 'Bus & Bahn']);
    expect(button('Zurück')).toBeUndefined();
  });

  it('comes back without a filter that is no longer there', async () => {
    await choose('Einkaufen');
    await choose('Bus & Bahn');
    await open('Arkaden');
    await toDepartures();
    surroundings.set(around(['a', 'b', 'c'], {}, ['inn']));
    await back('/surroundings');
    expect(place()).toBe('Arkaden');
    expect(filters()).toEqual(['Bus & Bahn']);

    await toDepartures();
    surroundings.set(around([]));
    await back('/surroundings');
    usual();
  });

  it('comes back to the way of a line, without the box to its stop', async () => {
    const line = () => said('app-surroundings-route h2');
    await choose('Bus & Bahn');
    await open('Arkaden');
    await tap(root().querySelector<HTMLElement>('.place__line')!);
    await vi.waitFor(() => expect(line()).toBe('Nord – Süd'));
    await toDepartures();
    expect(chosenStops()).toBe('Arkaden');
    expect(chosenLine()).toBe('1');

    await back('/surroundings');
    await vi.waitFor(() => expect(line()).toBe('Nord – Süd'));

    await toDepartures();
    surroundings.update((live) => ({ ...live, offline: true }));
    await back('/surroundings');
    expect(line()).toBeNull();
    expect(place()).toBe('Arkaden');
  });

  it('shows only the stop when its departures do not have the line', async () => {
    departures.set(board(['2']));
    await choose('Bus & Bahn');
    await open('Arkaden');
    await tap(root().querySelector<HTMLElement>('.place__line')!);
    await toDepartures();
    expect(chosenStops()).toBe('Arkaden');
    expect(chosenLine()).toBeNull();
  });

  it('opens the one stop chosen in the departures, and comes back to that choice', async () => {
    await departuresOf('b');
    await toSurroundings();
    expect(place()).toBe('Arkaden');
    expect(filters()).toEqual(['Bus & Bahn']);

    await back('/transit');
    expect(chosenStops()).toBe('Arkaden');
    expect(button('Zurück')).toBeUndefined();
  });

  it('opens none of several, and comes back to all of them', async () => {
    await departuresOf('a', 'c');
    await toSurroundings();
    expect(place()).toBeNull();
    expect(filters()).toEqual(['Bus & Bahn']);

    await back('/transit');
    expect(chosenStops()).toBe('Ortsmitte, Bahnhof');
  });

  it('makes no chain to and fro, and opens as usual afterwards', async () => {
    await choose('Bus & Bahn');
    await open('Bahnhof');
    for (let i = 0; i < 3; i++) {
      await toDepartures();
      expect(chosenStops()).toBe('Bahnhof');
      await toSurroundings();
      expect(place()).toBe('Bahnhof');
      expect(button('Zurück')).toBeUndefined();
    }

    await visit('/transit');
    expect(chosenStops()).toBe('Ortsmitte');
    await visit('/surroundings');
    usual();
  });

  it('opens as usual for stops it does not know, and with those it does', async () => {
    surroundings.set(around(['a']));
    await departuresOf('b', 'c');
    await toSurroundings();
    usual();
    await back('/transit');
    expect(chosenStops()).toBe('Arkaden, Bahnhof');

    await visit('/surroundings');
    await departuresOf('a', 'b');
    await toSurroundings();
    expect(place()).toBe('Ortsmitte');
  });

  describe('with a stored answer from before the stop', () => {
    beforeEach(async () => {
      surroundings.set(around(['a'], { receivedAt: HOUR_AGO() }));
      await departuresOf('b');
      await toSurroundings();
    });

    it('waits for the next answer', async () => {
      expect(said('.surroundings__message')).toContain('Wird geladen');

      surroundings.set(around(['a', 'b']));
      await settle();
      expect(place()).toBe('Arkaden');
      expect(filters()).toEqual(['Bus & Bahn']);
    });

    it.each([
      ['the next answer does not have it either', () => around(['a'])],
      ['the box does not answer', () => around(['a'], { receivedAt: HOUR_AGO(), failed: true })],
      ['the box is gone', () => around(['a'], { receivedAt: HOUR_AGO(), offline: true })],
    ])('opens as usual when %s, and stays so', async (_, next) => {
      surroundings.set(next());
      await settle();
      usual();

      surroundings.set(around(['a', 'b']));
      await settle();
      usual();
    });
  });

  it('opens the stop at once from a stored answer that has it', async () => {
    surroundings.set(around(['a', 'b'], { receivedAt: HOUR_AGO() }));
    await departuresOf('b');
    await toSurroundings();
    expect(place()).toBe('Arkaden');
  });

  it('works without the box, where the departures show the basic view', async () => {
    departures.update((live) => ({ ...live, offline: true }));
    surroundings.update((live) => ({ ...live, offline: true }));
    await choose('Bus & Bahn');
    await open('Arkaden');
    await toDepartures();
    expect(chosenStops()).toBe('Ortsmitte');

    await toSurroundings();
    expect(place()).toBe('Ortsmitte');
  });

  it('shows the next guest nothing of it', async () => {
    await choose('Bus & Bahn');
    await open('Arkaden');
    await toDepartures();
    epoch.set(2);
    await settle();
    expect(chosenStops()).toBe('Ortsmitte');
    expect(button('Zurück')).toBeUndefined();

    TestBed.inject(Location).back();
    await vi.waitFor(() => expect(router.url).toBe('/surroundings'));
    await settle();
    usual();
  });

  it('has no button to a section the room does not have or that is not set up', async () => {
    const { transit, surroundings } = active();
    await choose('Bus & Bahn');
    await open('Arkaden');
    active.set({ surroundings: surroundings! });
    await settle();
    expect(place()).toBe('Arkaden');
    expect(button('Abfahrten ansehen')).toBeUndefined();

    active.set({ transit: transit! });
    await visit('/transit');
    expect(chosenStops()).toBe('Ortsmitte');
    expect(button('In der Umgebung zeigen')).toBeUndefined();

    active.set({ transit: transit!, surroundings: null });
    await settle();
    expect(button('In der Umgebung zeigen')).toBeUndefined();
  });
});
