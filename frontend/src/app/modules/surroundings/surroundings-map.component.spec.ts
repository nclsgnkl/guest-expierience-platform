import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideIcons } from '@ng-icons/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PropertyContentService } from '../../core/content/property-content.service';
import { GuestAssetService } from '../../core/guest/guest-asset.service';
import { REGISTERED_ICONS } from '../../core/icons/registered-icons';
import type { LiveState } from '../../core/modules/module-api';
import { ModuleFiles } from '../../core/modules/module-files';
import { ModuleTheme } from '../../core/modules/module-theme';
import { MAP_LIBRARY } from './surroundings-map.component';
import { SurroundingsModuleComponent } from './surroundings-module.component';
import { SURROUNDINGS_LIVE, SURROUNDINGS_MODULE } from './surroundings.definition';

type Point = [lon: number, lat: number];
interface Camera {
  center?: Point | { lng: number; lat: number };
  zoom?: number;
}
interface Feature {
  properties: Record<string, unknown>;
  geometry: { coordinates: Point };
}

const HOME: Point = [12, 49];
const SMALL = { width: 316, height: 560 };
const ENLARGED = { width: 857, height: 560 };
/** Pixels per degree at zoom 0; as wide as high, which is all these tests need. */
const DEGREE = 512 / 360;

/** What of MapLibre the module uses, with a camera that is always there at once. */
class FakeMap {
  static readonly all: FakeMap[] = [];
  center: Point;
  zoom: number;
  removed = false;
  resized = 0;
  tiles: string[];
  features: Feature[] = [];
  /** The way of a line and its stops. */
  route: Feature[] = [];
  /** Tiles asked for once more. */
  readonly refreshed: object[] = [];
  /** What a tap finds. */
  found: Feature[] = [];
  expansionZoom = 15;
  leaves: Feature[] = [];
  private readonly listeners = new Map<string, ((event: object) => void)[]>();
  private readonly canvases = document.createElement('div');
  readonly touchZoomRotate = { disableRotation: () => undefined };
  readonly keyboard = { disableRotation: () => undefined };

  constructor(private readonly options: any) {
    this.center = options.center;
    this.zoom = options.zoom;
    this.tiles = options.style.sources.map.tiles;
    options.container.append(this.canvases);
    FakeMap.all.push(this);
    queueMicrotask(() => this.fire('style.load'));
  }

  on(name: string, listener: (event: object) => void): void {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
  }
  /** Whatever changes it is drawn at once, unless a test waits for that. */
  drawing = true;
  fire(name: string, event: object = {}): void {
    this.listeners.get(name)?.forEach((listener) => listener(event));
    if (this.drawing && ['moveend', 'sourcedata'].includes(name)) {
      this.fire('render');
    }
  }

  /** Known to it only after `resize`. */
  private size = SMALL;
  private measured() {
    const { height, width } = this.canvases.closest('.surroundings__map--enlarged')
      ? ENLARGED
      : SMALL;
    // its own while the map grows or shrinks
    const stage = this.canvases.closest<HTMLElement>('.map__stage')?.style.width;
    return { height, width: parseFloat(stage ?? '') || width };
  }
  get stageWidth() {
    return this.size.width;
  }
  private get scale() {
    return DEGREE * 2 ** this.zoom;
  }
  project(at: Point | { lng: number; lat: number }) {
    const [lon, lat] = Array.isArray(at) ? at : [at.lng, at.lat];
    const { width, height } = this.size;
    return {
      x: width / 2 + (lon - this.center[0]) * this.scale,
      y: height / 2 - (lat - this.center[1]) * this.scale,
    };
  }
  sees(at: Point): boolean {
    const { x, y } = this.project(at);
    return x > 0 && y > 0 && x < this.size.width && y < this.size.height;
  }
  cameraForBounds([[west, south], [east, north]]: [Point, Point], options: any) {
    const { top, right, bottom, left } = options.padding;
    const fits = Math.min(
      (this.size.width - left - right) / Math.max(1e-9, east - west),
      (this.size.height - top - bottom) / Math.max(1e-9, north - south),
    );
    const zoom = Math.min(options.maxZoom, Math.log2(fits / DEGREE));
    const scale = DEGREE * 2 ** zoom;
    return {
      center: {
        lng: (west + east) / 2 + (right - left) / 2 / scale,
        lat: (south + north) / 2 + (top - bottom) / 2 / scale,
      },
      zoom,
    };
  }
  jumpTo({ center, zoom }: Camera): void {
    if (center) {
      this.center = Array.isArray(center) ? center : [center.lng, center.lat];
    }
    const next = {
      center: { lng: this.center[0], lat: this.center[1] },
      zoom: zoom ?? this.zoom,
    };
    this.zoom = this.options.transformCameraUpdate(next).zoom;
    this.fire('move');
    this.fire('moveend');
  }
  /** Set: a movement takes until it is called. */
  arrive: (() => void) | null = null;
  slow = false;
  easeTo(camera: Camera): void {
    this.fire('zoomstart');
    if (this.slow) {
      this.arrive = () => {
        this.arrive = null;
        this.jumpTo(camera);
      };
    } else {
      this.jumpTo(camera);
    }
  }
  unproject([x, y]: Point) {
    const { width, height } = this.size;
    return {
      lng: this.center[0] + (x - width / 2) / this.scale,
      lat: this.center[1] - (y - height / 2) / this.scale,
    };
  }
  /** By the guest. */
  swipe(center: Point, zoom = this.zoom): void {
    this.fire('movestart', { originalEvent: new Event('touchmove') });
    this.jumpTo({ center, zoom });
  }

  getZoom = () => this.zoom;
  getCenter = () => ({ lng: this.center[0], lat: this.center[1] });
  isMoving = () => this.arrive !== null;
  /** The places are clustered for the zoom. */
  clustered = true;
  isSourceLoaded = () => this.clustered;
  resize = () => {
    this.resized++;
    this.size = this.measured();
  };
  redraw = () => this.fire('render');
  remove = () => (this.removed = true);
  getCanvas = () => document.createElement('canvas');
  getCanvasContainer = () => this.canvases;
  hasImage = () => true;
  updateImage = () => undefined;
  setPaintProperty = () => undefined;
  /** The numbers of the clusters it does not draw. */
  readonly unseen = new Set<number>();
  removeFeatureState = () => this.unseen.clear();
  setFeatureState = ({ id }: { id: number }, state: object) => {
    expect(state).toEqual({ aside: true });
    this.unseen.add(id);
  };
  refreshTiles = (_: string, tiles: object[]) => this.refreshed.push(...tiles);
  queryRenderedFeatures = () => this.found;
  querySourceFeatures = () => this.found;
  getSource = (name: string) => ({
    setData: ({ features }: { features: Feature[] }) =>
      name === 'route' ? (this.route = features) : (this.features = features),
    setTiles: (tiles: string[]) => (this.tiles = tiles),
    getClusterExpansionZoom: () => Promise.resolve(this.expansionZoom),
    getClusterLeaves: () => Promise.resolve(this.leaves),
  });
}

/** `east` in degrees; 0.01 is some 700 m. */
const place = (id: string, category: string, east: number, distance: number) => ({
  id,
  name: `Ort ${id}`,
  category,
  lat: HOME[1],
  lon: HOME[0] + east,
  distance,
});
const PLACES = [
  place('inn', 'restaurants', 0.01, 700),
  place('market', 'shopping', 0.004, 300),
  place('pizza', 'restaurants', 0.02, 1400),
  place('castle', 'sights', 0.55, 40_000),
  place('coast', 'sights', 5.5, 400_000),
];
const EXTRAS = {
  inn: { recommended: true },
  castle: { recommended: true },
  coast: { recommended: true },
  pizza: {
    benefit: { offer: { de: 'Espresso' }, redemption: { de: 'Karte zeigen' }, lastDay: null },
  },
};

describe('SurroundingsMapComponent, in its module', () => {
  let library: () => Promise<any>;
  let webgl2: object | null;

  beforeEach(() => {
    FakeMap.all.length = 0;
    webgl2 = { getExtension: () => null };
    library = vi.fn(() =>
      Promise.resolve({ Map: FakeMap, getVersion: () => '6.0.0', setWorkerUrl: () => undefined }),
    );
    const pen = new Proxy({}, { get: () => () => null, set: () => true });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
      kind === 'webgl2' ? webgl2 : pen) as never);
    vi.stubGlobal('Path2D', class {});
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = () => undefined;
        disconnect = () => undefined;
      },
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve({ ok: true, text: () => Promise.resolve('worker') })),
    );
    let blobs = 0;
    URL.createObjectURL = vi.fn(() => `blob:${++blobs}`);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      return (this.closest('.surroundings__map--enlarged') ? ENLARGED : SMALL) as DOMRect;
    });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideIcons(REGISTERED_ICONS),
        { provide: MAP_LIBRARY, useValue: () => library() },
        { provide: ModuleTheme, useValue: { current: signal('light') } },
        {
          provide: ModuleFiles,
          useValue: {
            address: (key: string, version: string, name: string) => `${key}/${version}/${name}`,
            request: (url: string) => ({ url }),
          },
        },
        { provide: PropertyContentService, useValue: { property: () => ({ menuItems: [] }) } },
        {
          provide: GuestAssetService,
          useValue: { use: () => ({ url: signal(null), release: () => undefined }) },
        },
      ],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const content = (mapVersion: string | null = 'v1') =>
    SURROUNDINGS_MODULE.resolve(
      SURROUNDINGS_MODULE.parse(
        {
          position: { lat: HOME[1], lon: HOME[0] },
          mapVersion,
          signature: {},
          extras: EXTRAS,
        },
        'de',
      )!,
      (text) => text['de']!,
    );
  const live = (places: object[] = PLACES, receivedAt = 1, rest: object = {}): LiveState => ({
    data: SURROUNDINGS_LIVE.parse({ places, loadedAt: '2026-12-20T02:10:00Z', ...rest }),
    receivedAt,
    failed: false,
  });

  async function render(screen = content(), state = live(), params: object | null = null) {
    const fixture = TestBed.createComponent(SurroundingsModuleComponent);
    const root = fixture.nativeElement as HTMLElement;
    const said = (selector: string) =>
      root.querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim() ?? null;
    /** Loading the code of the map takes a real moment. */
    const settle = async () => {
      for (let i = 0; i < 5; i++) {
        await new Promise((resolve) => setTimeout(resolve));
        await fixture.whenStable();
      }
    };
    fixture.componentRef.setInput('content', screen);
    fixture.componentRef.setInput('live', state);
    fixture.componentRef.setInput('params', params);
    fixture.autoDetectChanges();
    await import('./surroundings-map.component');
    await settle();
    const press = async (selector: string, text = '') => {
      const found = [...root.querySelectorAll<HTMLElement>(selector)].find((element) =>
        (element.getAttribute('aria-label') ?? element.textContent).includes(text),
      );
      expect(found, `${selector} ${text}`).toBeDefined();
      found!.click();
      await settle();
    };
    return {
      fixture,
      root,
      said,
      settle,
      press,
      map: () => FakeMap.all.at(-1)!,
      set: async (name: string, value: unknown) => {
        fixture.componentRef.setInput(name, value);
        await settle();
      },
      pins: () =>
        [...root.querySelectorAll('.pin')].map((pin) => pin.getAttribute('aria-label')).sort(),
      chosen: () =>
        root.querySelector('.pin[aria-pressed=true]')?.getAttribute('aria-label') ?? null,
      enlarged: () => root.querySelector('.surroundings__map--enlarged') !== null,
      tapMap: async (...found: Feature[]) => {
        FakeMap.all.at(-1)!.found = found;
        FakeMap.all.at(-1)!.fire('click', { point: { x: 0, y: 0 } });
        await settle();
      },
      choose: (filter: string) => press('.surroundings__filter', filter),
      open: (name: string) => press('.list__row', name),
      tapPin: (name: string) => press('.pin', name),
      enlarge: () => press('.map__enlarge'),
    };
  }
  const cluster: Feature = {
    properties: { cluster_id: 7, point_count: 2 },
    geometry: { coordinates: [12.02, 49] },
  };

  describe('without a map', () => {
    const list = async (view: Awaited<ReturnType<typeof render>>) => {
      expect(view.root.querySelector('.surroundings__places')!.nextElementSibling).toBeNull();
      expect(view.said('.surroundings__source')).toContain('Orte: © OpenStreetMap-Mitwirkende');
      await view.open('Ort inn');
      expect(view.said('app-surroundings-place h2')).toBe('Ort inn');
    };

    it('stays with the list when the screen has no WebGL2, and loads nothing for it', async () => {
      webgl2 = null;
      await list(await render());
      expect(library).not.toHaveBeenCalled();
    });

    it('stays with the list when the box has no map', async () => {
      await list(await render(content(null)));
      expect(library).not.toHaveBeenCalled();
    });

    it('goes back to the list when the library cannot be loaded or started', async () => {
      library = () => Promise.reject(new Error('offline'));
      await list(await render());

      library = () =>
        Promise.resolve({
          Map: class {
            constructor() {
              throw new Error('no context');
            }
          },
          getVersion: () => '6.0.0',
          setWorkerUrl: () => undefined,
        });
      await list(await render());
    });
  });

  it('goes back to the list when the box is switched off before the worker is there', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
    const view = await render();

    expect(FakeMap.all).toEqual([]);
    expect(view.root.querySelector('.surroundings__map')).toBeNull();
    await view.open('Ort inn');
    expect(view.said('app-surroundings-place h2')).toBe('Ort inn');
  });

  it('has its map again when the section is reopened while the box is switched off', async () => {
    const workers: string[] = [];
    library = () =>
      Promise.resolve({
        Map: FakeMap,
        getVersion: () => '6.0.0',
        setWorkerUrl: (url: string) => workers.push(url),
      });
    (await render()).fixture.destroy();
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));

    for (let i = 0; i < 3; i++) {
      const view = await render();
      expect(view.root.querySelector('.surroundings__map')).not.toBeNull();
      view.fixture.destroy();
    }
    expect(FakeMap.all.map(({ removed }) => removed)).toEqual([true, true, true, true]);
    expect(new Set(workers)).toEqual(new Set(['blob:1']));
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  });

  it('asks for the worker again after it could not be had', async () => {
    const answers = [
      () => Promise.reject(new TypeError('offline')),
      () => Promise.resolve({ ok: false }),
      () => Promise.resolve({ ok: true, text: () => Promise.resolve('worker') }),
    ];
    vi.stubGlobal('fetch', () => answers.shift()!());

    for (const there of [false, false, true]) {
      const view = await render();
      expect(view.root.querySelector('.surroundings__map') !== null).toBe(there);
      view.fixture.destroy();
    }
  });

  it('first shows the property and what is recommended near, not far away', async () => {
    const view = await render();
    const { map } = view;

    expect(map().sees(HOME)).toBe(true);
    expect(map().sees([12.01, 49])).toBe(true);
    expect(map().sees([12.55, 49])).toBe(false);
    expect(map().zoom).toBeGreaterThan(12);
    expect(view.chosen()).toBeNull();
  });

  it('is not pushed out by far places, neither at first nor with "Zur Unterkunft"', async () => {
    const near = PLACES.slice(0, 2);
    const far = [place('abbey', 'sights', 0.13, 9500), place('gorge', 'sights', 0.33, 24_000)];
    const views = async (places: object[]) => {
      const view = await render(content(), live(places));
      const seen = () => ({ zoom: view.map().zoom, center: view.map().center });
      await view.choose('Alle');
      const small = seen();
      await view.enlarge();
      const enlarged = seen();
      view.map().swipe([12.3, 49.2], 11);
      await view.press('.map__tools .map__button', 'Zur Unterkunft');
      expect(seen()).toEqual(enlarged);
      return { small, enlarged };
    };

    expect(await views([...near, ...far])).toEqual(await views(near));
  });

  it('draws recommended places apart from those it clusters, benefits told by their pin', async () => {
    const view = await render();
    await view.choose('Alle');

    expect(view.pins()).toEqual(['Ort castle', 'Ort coast', 'Ort inn']);
    expect(view.map().features.map(({ properties }) => properties)).toEqual([
      { id: 'market', image: 'phosphorBasket' },
      { id: 'pizza', image: 'phosphorForkKnife benefit' },
    ]);
  });

  it('shows the places of the filter, in the first view again', async () => {
    const view = await render();
    await view.choose('Alle');
    const first = { zoom: view.map().zoom, center: view.map().center };
    view.map().swipe([12.3, 49.2], 11);

    await view.choose('Restaurants');
    expect(view.map().sees(HOME)).toBe(true);
    expect(view.pins()).toEqual(['Ort inn']);
    expect(view.map().features.map(({ properties }) => properties['id'])).toEqual(['pizza']);

    view.map().swipe([12.3, 49.2], 11);
    await view.choose('Alle');
    expect(view.map()).toMatchObject(first);
    expect(FakeMap.all).toHaveLength(1);
  });

  it('stays where the guest moved it when new data come', async () => {
    const view = await render();
    view.map().swipe([12.3, 49.2], 11);

    await view.set('live', live(PLACES.slice(1), 2));

    expect(view.map()).toMatchObject({ center: [12.3, 49.2], zoom: 11 });
    expect(view.pins()).toEqual(['Ort castle', 'Ort coast']);
  });

  it('goes to a place opened in the list and back with it', async () => {
    const view = await render();
    const first = view.map().center;

    await view.open('Ort castle');
    expect(view.chosen()).toBe('Ort castle');
    expect(view.map().sees([12.55, 49])).toBe(true);
    // 40 km away the box has tiles to z13 only
    expect(view.map().zoom).toBeLessThanOrEqual(15);
    view.map().swipe([12.55, 49], 17);
    expect(view.map().zoom).toBe(15);

    await view.press('.place__back');
    await view.open('Ort coast');
    expect(view.map().sees([17.5, 49])).toBe(true);
    expect(view.map().zoom).toBeLessThanOrEqual(10);
    await view.press('.place__back');
    expect(view.map().center).toEqual(first);
    expect(view.chosen()).toBeNull();
  });

  it('opens a tapped place in place of the list', async () => {
    const view = await render();
    await view.choose('Alle');

    await view.tapMap({ properties: { id: 'pizza' }, geometry: { coordinates: [12.02, 49] } });
    expect(view.said('app-surroundings-place h2')).toBe('Ort pizza');
    expect(view.chosen()).toBe('Ort pizza');
    // never in a cluster
    expect(view.map().features.map(({ properties }) => properties['id'])).toEqual(['market']);

    await view.tapPin('Ort inn');
    expect(view.said('app-surroundings-place h2')).toBe('Ort inn');
  });

  describe('with stops', () => {
    const stop = (id: string, east: number, distance: number) => ({
      ...place(id, 'stops', east, distance),
      name: `Halt ${id}`,
      kind: 'bus',
      lines: null,
    });
    const stops = [stop('near', 0.005, 350), stop('far', 0.1, 7000), stop('farther', 0.2, 14_000)];
    const withStops = () => live(PLACES, 1, { stops });

    it('draws each apart from clusters, and shows the near ones first like places', async () => {
      const view = await render(content(), withStops());
      await view.choose('Einkaufen');
      await view.choose('Bus & Bahn');

      expect(view.pins()).toEqual(['Halt far', 'Halt farther', 'Halt near']);
      expect(view.map().features.map(({ properties }) => properties['id'])).toEqual(['market']);
      expect(view.map().sees([12.005, 49])).toBe(true);
      expect(view.map().sees([12.1, 49])).toBe(false);
    });

    it('opened for one stop, has it chosen and goes to it', async () => {
      const view = await render(content(), withStops(), { stops: ['far'], filters: [] });
      expect(view.chosen()).toBe('Halt far');
      expect(view.map().sees([12.1, 49])).toBe(true);

      await view.press('.place__back');
      expect(view.map().sees([12.1, 49])).toBe(false);
    });

    it('opened for several, shows all of them until another filter or the way home', async () => {
      const several = { stops: ['near', 'farther'], filters: [] };
      for (const leave of [
        (view: Awaited<ReturnType<typeof render>>) => view.choose('Einkaufen'),
        (view: Awaited<ReturnType<typeof render>>) =>
          view.press('.map__tools .map__button', 'Zur Unterkunft'),
      ]) {
        const view = await render(content(), withStops(), several);
        const seen = () =>
          [HOME, [12.005, 49], [12.2, 49]].map((at) => view.map().sees(at as Point));
        expect(view.chosen()).toBeNull();
        expect(seen()).toEqual([true, true, true]);
        await view.enlarge();
        expect(seen()).toEqual([true, true, true]);
        await view.set('live', { ...withStops(), receivedAt: 2 });
        expect(seen()).toEqual([true, true, true]);

        await leave(view);
        expect(seen()).toEqual([true, true, false]);
        view.fixture.destroy();
      }
    });
  });

  describe('with the way of a line', () => {
    const point = (name: string, east: number, rest: object = {}) => ({
      name,
      lat: HOME[1],
      lon: HOME[0] + east,
      ...rest,
    });
    const LEGS = [
      { from: 0, to: 1 },
      { from: 1, to: 2 },
      { from: 2, to: 3 },
    ];
    const WAY = {
      points: [
        point('Wutzlhofen', -0.1),
        point('Halt near', 0.005),
        point('Dom', 0.05),
        point('Graß', 0.2),
        point('Ohne Lage', 0, { lat: null, lon: null }),
      ],
      here: 1,
      legs: LEGS,
      ends: [0, 3],
      varies: false,
    };
    const stops = [
      { ...place('near', 'stops', 0.005, 350), name: 'Halt near', kind: 'bus', lines: ['1'] },
    ];
    const withStop = () => live(PLACES, 1, { stops });
    const answer = (route: object | null, receivedAt = 2): LiveState => ({
      ...live(PLACES, receivedAt, { stops, route }),
      query: { stop: 'near', line: '1' },
    });

    async function withRoute(route: object = WAY) {
      const view = await render(content(), withStop(), { stops: ['near'], filters: [] });
      const before = { zoom: view.map().zoom, center: view.map().center };
      await view.press('.place__line', '');
      await view.set('live', answer(route));
      // an answer waits for the spinner
      await vi.waitFor(() => expect(view.root.querySelector('.route__stops')).not.toBeNull(), 2000);
      await view.settle();
      const dots = () => view.map().route.filter(({ properties }) => 'point' in properties);
      return {
        ...view,
        before,
        dots,
        lines: () => view.map().route.length - dots().length,
        tapDot: (index: number) =>
          view.tapMap(dots().find(({ properties }) => properties['point'] === index)!),
      };
    }

    it('shows its stops, their connections and ends, and no other places', async () => {
      const view = await withRoute();

      expect(view.pins()).toEqual(['Graß', 'Halt near', 'Wutzlhofen']);
      expect(view.chosen()).toBe('Halt near');
      expect(view.map().features).toEqual([]);
      expect(view.dots().map(({ properties }) => properties['name'])).toEqual([
        'Halt near',
        'Wutzlhofen',
        'Graß',
        'Dom',
      ]);
      expect(view.lines()).toBe(3);
      expect(view.said('app-surroundings-route')).toContain('Verbindung schematisch');
      expect(view.said('app-surroundings-route')).toContain('Ohne Lage');
    });

    it('shows all of it with the property at first, and the stop again afterwards', async () => {
      const view = await withRoute();
      for (const at of [HOME, [11.9, 49], [12.2, 49]] as Point[]) {
        expect(view.map().sees(at)).toBe(true);
      }

      await view.press('.route__back');
      expect(view.said('app-surroundings-place h2')).toBe('Halt near');
      expect(view.map()).toMatchObject(view.before);
      expect(view.map().route).toEqual([]);
      expect(view.pins()).toContain('Halt near');
    });

    it('leaves the property out where it is far from it', async () => {
      const points = WAY.points.map((it) => ({ ...it, lon: it.lon === null ? null : it.lon! + 1 }));
      const view = await withRoute({ ...WAY, points });
      expect(view.map().sees([13.2, 49])).toBe(true);
      expect(view.map().sees(HOME)).toBe(false);

      await view.enlarge();
      await view.press('.map__tools .map__button', 'Zur Unterkunft');
      expect(view.map().sees(HOME)).toBe(true);
    });

    it('stays where the guest moved it when the way changes', async () => {
      const view = await withRoute();
      view.map().swipe([12.3, 49.2], 11);
      await view.set('live', answer({ ...WAY, legs: LEGS.slice(1) }, 3));

      expect(view.map()).toMatchObject({ center: [12.3, 49.2], zoom: 11 });
      expect(view.lines()).toBe(2);
    });

    it('names a tapped stop, until the guest taps elsewhere', async () => {
      const view = await withRoute();
      await view.tapDot(2);
      expect(view.said('.pointed')).toBe('Dom');
      expect(view.chosen()).toBe('Halt near');

      await view.tapMap();
      expect(view.said('.pointed')).toBeNull();
      expect(view.said('app-surroundings-route')).not.toBeNull();
    });

    it('has a card on the enlarged map, which leads to the stops or back to the one', async () => {
      const view = await withRoute();
      await view.enlarge();
      expect(view.said('.route-card')).toMatch(/^1 ?Wutzlhofen – Graß ?Verbindung schematisch/);
      expect(view.said('.card')).toBeNull();

      await view.press('.route-card .map__button', 'Alle Halte');
      expect(view.enlarged()).toBe(false);
      expect(view.root.querySelector('.route__stops')).not.toBeNull();

      await view.enlarge();
      await view.press('.map__route > .map__button', 'Zur Haltestelle');
      expect(view.enlarged()).toBe(false);
      expect(view.said('app-surroundings-place h2')).toBe('Halt near');
    });

    it('is left with another filter, also enlarged', async () => {
      const view = await withRoute();
      await view.enlarge();
      await view.choose('Restaurants');

      expect(view.said('.route-card')).toBeNull();
      expect(view.map().route).toEqual([]);
      expect(view.map().features.map(({ properties }) => properties['id'])).toEqual(['pizza']);
      expect(view.map().sees([12.2, 49])).toBe(false);
    });
  });

  describe('has pins that', () => {
    const standOf = (view: Awaited<ReturnType<typeof render>>, name: string) => {
      const pin = view.root.querySelector<HTMLElement>(`[aria-label="${name}"]`)!;
      return ['--turn', '--arm'].map((name) => pin.style.getPropertyValue(name)).join(' ');
    };
    /** Where the head of a pin is, 2.5 rem above its tip; for jsdom a rem is a pixel. */
    const above = (view: Awaited<ReturnType<typeof render>>, [lon, lat]: Point): Point => {
      const degrees = (2.5 * 360 * Math.cos((49 * Math.PI) / 180)) / (512 * 2 ** view.map().zoom);
      return [lon, lat + degrees];
    };

    it('move away from a cluster they would hide', async () => {
      const view = await render();
      const upright = standOf(view, 'Ort inn');

      view.map().found = [{ ...cluster, geometry: { coordinates: above(view, [12.01, 49]) } }];
      view.map().fire('idle');
      await view.settle();
      expect(standOf(view, 'Ort inn')).not.toBe(upright);
    });

    it('stand upright at once where the map had drawn the tapped place itself', async () => {
      const view = await render();
      await view.choose('Restaurants');
      const pizza = {
        properties: { id: 'pizza' },
        geometry: { coordinates: [12.02, 49] as Point },
      };
      view.map().found = [pizza];
      view.map().fire('idle');
      await view.settle();
      await view.tapMap(pizza);
      const stand = standOf(view, 'Ort pizza');
      expect(stand).toBe('0deg 2.45rem');

      view.map().found = [];
      view.map().fire('idle');
      await view.settle();
      expect(standOf(view, 'Ort pizza')).toBe(stand);
    });

    it('stay as they are on the way to them, and turn once the map rests', async () => {
      const view = await render();
      const map = view.map();
      const upright = standOf(view, 'Ort inn');
      map.slow = true;
      await view.open('Ort inn');
      map.clustered = false;
      expect(standOf(view, 'Ort inn')).toBe(upright);

      map.arrive!();
      // still those of the zoom before
      map.found = [{ ...cluster, geometry: { coordinates: above(view, [12.01, 49]) } }];
      map.fire('idle');
      await view.settle();
      expect(standOf(view, 'Ort inn')).toBe(upright);

      map.clustered = true;
      map.fire('sourcedata', { sourceId: 'places' });
      await view.settle();
      const turned = standOf(view, 'Ort inn');
      expect(turned).not.toBe(upright);

      map.found = [];
      map.fire('idle');
      await view.settle();
      expect(standOf(view, 'Ort inn')).toBe(turned);
    });

    it('stay the same elements in the same order when one is chosen', async () => {
      const view = await render();
      const pins = () => [...view.root.querySelectorAll('.pin')];
      const before = pins();
      const moved = vi.spyOn(Node.prototype, 'insertBefore');
      await view.tapPin('Ort coast');
      expect(view.chosen()).toBe('Ort coast');
      expect(pins()).toEqual(before);
      expect(moved.mock.calls.filter(([node]) => before.includes(node as Element))).toEqual([]);
    });
  });

  describe('has beside the property', () => {
    const at = (id: number, count: number, [lon, lat]: Point = HOME): Feature => ({
      properties: { cluster_id: id, point_count: count },
      geometry: { coordinates: [lon, lat] },
    });
    type View = Awaited<ReturnType<typeof render>>;
    const group = (view: View) => view.root.querySelector<HTMLElement>('.pin--group');
    const standOf = (element: HTMLElement) =>
      ['--turn', '--arm'].map((name) => element.style.getPropertyValue(name)).join(' ');
    const drawn = async (view: View, ...found: Feature[]) => {
      view.map().found = found;
      view.map().fire('sourcedata', { sourceId: 'places' });
      await view.settle();
    };

    it('the cluster it would hide, which the map no longer draws', async () => {
      const view = await render();
      // the same out of two tiles, and one that has its place
      await drawn(view, at(7, 5), at(7, 5), at(8, 2, [12.02, 49]));

      expect(view.root.querySelectorAll('.pin--group')).toHaveLength(1);
      expect(group(view)!.textContent.trim()).toBe('5');
      expect(group(view)!.getAttribute('aria-label')).toBe('5 Orte');
      expect(parseFloat(group(view)!.style.getPropertyValue('--arm'))).toBeGreaterThan(4);
      expect([...view.map().unseen]).toEqual([7]);

      await drawn(view, at(8, 2, [12.02, 49]));
      expect(group(view)).toBeNull();
      expect([...view.map().unseen]).toEqual([]);
    });

    it('a way into that cluster, and none where the property is', async () => {
      const view = await render();
      await drawn(view, at(7, 5, [12.00001, 49]));
      const { zoom } = view.map();

      await view.tapMap(at(7, 5, [12.00001, 49]));
      expect(view.map().zoom).toBe(zoom);
      group(view)!.click();
      await view.settle();
      expect(view.map()).toMatchObject({ zoom: 15, center: [12.00001, 49] });
      expect(view.chosen()).toBeNull();
    });

    it('its places around it where no zoom breaks it up', async () => {
      const view = await render();
      await drawn(view, at(7, 2));
      view.map().expansionZoom = 18;
      view.map().leaves = ['market', 'pizza'].map((id) => ({ ...at(7, 2), properties: { id } }));
      group(view)!.click();
      await view.settle();

      // they are no cluster any more
      await drawn(view);
      expect(group(view)).toBeNull();
      const [market, pizza] = ['market', 'pizza'].map((id) => {
        const { style } = view.root.querySelector<HTMLElement>(`[aria-label="Ort ${id}"]`)!;
        return ['--x', '--y', '--arm'].map((name) => parseFloat(style.getPropertyValue(name)));
      });
      for (const [x, y, arm] of [market!, pizza!]) {
        expect(Math.max(Math.abs(x!), Math.abs(y!))).toBeGreaterThan(3.3);
        // its line leads to its head
        expect(arm).toBeCloseTo(Math.hypot(x!, y!), 5);
      }
      await view.tapPin('Ort pizza');
      expect(view.chosen()).toBe('Ort pizza');
    });

    it('the same as before after a tap, though the map numbers its clusters anew', async () => {
      const view = await render();
      await drawn(view, at(7, 5));
      const before = group(view)!;
      const stand = standOf(before);

      await view.tapPin('Ort inn');
      await drawn(view, at(9, 5));
      view.map().swipe([12.001, 49]);
      await view.settle();

      expect(group(view)).toBe(before);
      expect(standOf(before)).toBe(stand);
      expect([...view.map().unseen]).toEqual([9]);
    });

    it('no cluster of the filter before', async () => {
      const view = await render();
      await drawn(view, at(7, 5));
      view.map().clustered = false;
      await view.choose('Restaurants');
      expect(group(view)).toBeNull();

      view.map().clustered = true;
      await drawn(view, at(9, 2));
      expect(group(view)!.textContent.trim()).toBe('2');
    });

    it('what the map has drawn for the new zoom, never what is left of the old one', async () => {
      const view = await render();
      await drawn(view, at(7, 5));
      const map = view.map();
      map.drawing = false;
      map.found = [at(39, 9)];
      map.swipe(HOME, 13);
      await view.settle();
      expect(group(view)!.textContent.trim()).toBe('5');

      map.found = [at(40, 3)];
      map.fire('render');
      await view.settle();
      expect(group(view)!.textContent.trim()).toBe('3');
    });
  });

  it('zooms into a cluster', async () => {
    const view = await render();
    await view.tapMap(cluster);

    expect(view.map()).toMatchObject({ zoom: 15, center: [12.02, 49] });
    expect(view.said('app-surroundings-place')).toBeNull();
  });

  it('spreads out a cluster that no zoom breaks up', async () => {
    const view = await render();
    await view.choose('Alle');
    view.map().expansionZoom = 18;
    view.map().leaves = ['market', 'pizza'].map((id) => ({ ...cluster, properties: { id } }));

    await view.tapMap(cluster);
    expect(view.pins()).toContain('Ort market');
    await view.tapPin('Ort pizza');

    expect(view.chosen()).toBe('Ort pizza');
    expect(view.pins()).not.toContain('Ort market');
  });

  describe('enlarged', () => {
    it('is the same map, resized, over the untouched list', async () => {
      const view = await render();
      view.root.querySelector('.list__scroller')!.scrollTop = 80;
      const { resized } = view.map();
      await view.enlarge();

      expect(view.enlarged()).toBe(true);
      expect(view.map().resized).toBe(resized + 1);
      await view.press('.map__to-list');
      expect(view.enlarged()).toBe(false);
      expect(view.root.querySelector('.list__scroller')!.scrollTop).toBe(80);
      expect(FakeMap.all).toHaveLength(1);
    });

    it('keeps what was open beside the map beneath it, out of reach', async () => {
      const view = await render();
      await view.open('Ort inn');
      const place = view.root.querySelector('app-surroundings-place');
      const places = view.root.querySelector<HTMLElement>('.surroundings__places')!;
      await view.enlarge();
      expect(places.inert).toBe(true);
      await view.press('.card .map__button--solid');
      expect(view.root.querySelector('app-surroundings-place')).toBe(place);
      expect(places.inert).toBe(false);
    });

    describe('by an animation', () => {
      let running: { from: string; onfinish: () => void; cancel: () => void }[];
      let duration: string;
      /** To the end, the camera first. */
      const finish = async (view: Awaited<ReturnType<typeof render>>) => {
        view.map().arrive?.();
        running.at(-1)?.onfinish();
        await view.settle();
      };
      const cameraOf = (view: Awaited<ReturnType<typeof render>>) => {
        const [lon, lat] = view.map().center;
        return [lon, lat, view.map().zoom].map((n) => n.toFixed(6));
      };
      /** How far the property is from the right edge, which stays where it is. */
      const homeOf = (view: Awaited<ReturnType<typeof render>>) => {
        const { x, y } = view.map().project(HOME);
        return [view.map().stageWidth - x, y].map(Math.round);
      };

      beforeEach(() => {
        running = [];
        duration = '250ms';
        // jsdom does not hand on custom properties
        const read = CSSStyleDeclaration.prototype.getPropertyValue;
        vi.spyOn(CSSStyleDeclaration.prototype, 'getPropertyValue').mockImplementation(function (
          this: CSSStyleDeclaration,
          name: string,
        ) {
          return name === '--motion-duration-medium' ? duration : read.call(this, name);
        });
        Element.prototype.animate = vi.fn((frames: any) => {
          const animation = {
            from: frames[0].marginLeft,
            onfinish: () => undefined,
            cancel: vi.fn(),
          };
          running.push(animation);
          return animation as never;
        });
      });
      afterEach(() => {
        delete (Element.prototype as Partial<Element>).animate;
      });

      async function moving() {
        const view = await render();
        view.map().slow = true;
        return view;
      }

      it('draws the map at each size only once, and what is seen stays where it is', async () => {
        const view = await moving();
        const { resized } = view.map();
        const home = homeOf(view);
        await view.enlarge();
        expect(running.map(({ from }) => from)).toEqual(['541px']);
        expect(view.map().resized).toBe(resized + 1);
        expect(homeOf(view)).toEqual(home);
        await finish(view);
        expect(view.map().resized).toBe(resized + 1);

        await view.press('.map__to-list');
        expect(running.at(-1)!.from).toBe('-541px');
        expect(view.map().resized).toBe(resized + 1);
        view.map().arrive!();
        const before = homeOf(view);
        await finish(view);
        expect(view.map().resized).toBe(resized + 2);
        expect(homeOf(view)).toEqual(before);
      });

      it('ends with the view it has without, there and back', async () => {
        for (const start of [
          async () => undefined,
          (view: Awaited<ReturnType<typeof render>>) => view.open('Ort inn'),
          async (view: Awaited<ReturnType<typeof render>>) => view.map().swipe([12.3, 49.2], 11),
        ]) {
          const views = [];
          for (const slow of [false, true]) {
            duration = slow ? '250ms' : '0ms';
            running = [];
            const view = await render();
            await start(view);
            view.map().slow = slow;
            const seen = [];
            await view.enlarge();
            await finish(view);
            seen.push(cameraOf(view));
            await view.press('.map__to-list');
            await finish(view);
            seen.push(cameraOf(view));
            expect(running).toHaveLength(slow ? 2 : 0);
            views.push(seen);
            view.fixture.destroy();
          }
          expect(views[1]).toEqual(views[0]);
        }
      });

      it('may be turned back on its way, and tapped', async () => {
        const view = await moving();
        const first = cameraOf(view);
        await view.enlarge();
        await view.press('.map__to-list');
        expect(running[0]!.cancel).toHaveBeenCalled();
        await finish(view);
        expect(view.enlarged()).toBe(false);
        expect(cameraOf(view)).toEqual(first);

        await view.enlarge();
        await view.tapPin('Ort inn');
        await finish(view);
        expect(view.said('.card h2')).toBe('Ort inn');
        expect(view.map().sees([12.01, 49])).toBe(true);
        expect(FakeMap.all).toHaveLength(1);
      });
    });

    it('tells about a tapped place in a card, and opens it with "Details"', async () => {
      const view = await render();
      await view.enlarge();
      await view.tapMap({ properties: { id: 'pizza' }, geometry: { coordinates: [12.02, 49] } });

      expect(view.enlarged()).toBe(true);
      expect(view.said('app-surroundings-place')).toBeNull();
      expect(view.said('.card')).toMatch(/^Ort pizza Restaurant · 1,4 km ?Gästevorteil Details$/);

      await view.press('.card .map__button', 'Details');
      expect(view.enlarged()).toBe(false);
      expect(view.said('app-surroundings-place h2')).toBe('Ort pizza');
      expect(view.map().sees([12.02, 49])).toBe(true);
    });

    it('keeps an open place chosen; "Zur Liste" and the cross let go of it', async () => {
      const view = await render();
      await view.open('Ort inn');
      await view.enlarge();
      expect(view.said('.card h2')).toBe('Ort inn');
      expect(view.map().sees([12.01, 49])).toBe(true);

      await view.press('.map__to-list');
      expect(view.said('app-surroundings-place')).toBeNull();
      expect(view.chosen()).toBeNull();

      await view.enlarge();
      await view.tapPin('Ort inn');
      await view.press('.card__close');
      expect(view.said('.card')).toBeNull();
      expect(view.enlarged()).toBe(true);
    });

    it('stays enlarged with another filter', async () => {
      const view = await render();
      await view.enlarge();
      await view.tapPin('Ort inn');
      await view.choose('Einkaufen');

      expect(view.enlarged()).toBe(true);
      expect(view.said('.card')).toBeNull();
    });

    it('goes back to the property', async () => {
      const view = await render();
      await view.enlarge();
      view.map().swipe([13, 50], 9);

      await view.press('.map__tools .map__button', 'Zur Unterkunft');
      expect(view.map().sees(HOME)).toBe(true);
    });

    it('is over, and the map released, once the section is left', async () => {
      const view = await render();
      await view.enlarge();
      view.fixture.destroy();
      expect(view.map().removed).toBe(true);

      const next = await render();
      expect(next.enlarged()).toBe(false);
      expect(next.map().removed).toBe(false);
    });

    it('is over when the map is gone', async () => {
      const view = await render();
      await view.enlarge();
      await view.set('content', content(null));

      expect(view.map().removed).toBe(true);
      await view.open('Ort inn');
      expect(view.said('app-surroundings-place h2')).toBe('Ort inn');
    });
  });

  it('starts no map when the section was left while its code was loading', async () => {
    let loaded = (_: unknown): void => undefined;
    library = () => new Promise((resolve) => (loaded = resolve));
    const view = await render();
    view.fixture.destroy();
    loaded({ Map: FakeMap, getVersion: () => '6.0.0', setWorkerUrl: () => undefined });
    await Promise.resolve();

    expect(FakeMap.all).toEqual([]);
  });

  it('exchanges the tiles for a new map on the box, and nothing else', async () => {
    const view = await render();
    view.map().swipe([12.3, 49.2], 11);
    expect(view.map().tiles).toEqual(['surroundings/v1/{z}-{x}-{y}']);

    await view.set('content', content('v2'));

    expect(view.map().tiles).toEqual(['surroundings/v2/{z}-{x}-{y}']);
    expect(view.map()).toMatchObject({ center: [12.3, 49.2], zoom: 11 });
    expect(FakeMap.all).toHaveLength(1);
  });

  it('asks again for tiles it could not get, once the box answers', async () => {
    const view = await render();
    const { refreshed } = view.map();
    const tile = { z: 13, x: 4371, y: 2803 };

    await view.set('live', live(PLACES, 2));
    expect(refreshed).toEqual([]);

    view.map().fire('error', { tile: { tileID: { canonical: tile } } });
    await view.set('live', { ...live(PLACES, 2), offline: true });
    expect(refreshed).toEqual([]);
    await view.set('live', live(PLACES, 3));
    expect(refreshed).toEqual([tile]);
    await view.set('live', live(PLACES, 4));
    expect(refreshed).toEqual([tile]);
  });

  it('names the source of the map, also without places of the map data', async () => {
    const own = [place('own', 'sights', 0.01, 700)];
    const view = await render(content(), live(own, 1, { loadedAt: null }));

    expect(view.said('.map__source')).toBe('© OpenStreetMap-Mitwirkende');
    expect(view.said('.surroundings__source')).toBe(
      'Karte und Orte: ODbL, openstreetmap.org/copyright',
    );
    await view.set('live', live());
    expect(view.said('.surroundings__source')).toContain('Orte vom 20. Dezember 2026');
  });
});
