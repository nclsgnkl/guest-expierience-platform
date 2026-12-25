import {
  Component,
  DestroyRef,
  ElementRef,
  InjectionToken,
  afterNextRender,
  afterRenderEffect,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
  viewChildren,
} from '@angular/core';
import { NgIcon, injectNgIcons, provideIcons } from '@ng-icons/core';
import { phosphorFlagFill, phosphorHouseFill } from '@ng-icons/phosphor-icons/fill';
import {
  phosphorArrowsOut,
  phosphorListBullets,
  phosphorMinus,
  phosphorPlus,
} from '@ng-icons/phosphor-icons/regular';
import type {
  GeoJSONSource,
  Map as MapLibreMap,
  MapGeoJSONFeature,
  MapMouseEvent,
  VectorTileSource,
} from 'maplibre-gl';

import { ModuleFiles } from '../../core/modules/module-files';
import { ModuleTheme } from '../../core/modules/module-theme';
import { pinPainter, type MapImage } from './map-images';
import {
  CLUSTER_IMAGE,
  CLUSTERS,
  PLACES,
  ROUTE,
  ROUTE_STOPS,
  TILES,
  mapColors,
  mapStyle,
  nameBeside,
  type MapColors,
} from './map-style';
import {
  CLOSEST,
  OVERVIEW_KM,
  arrange,
  arrangeRoute,
  atHome,
  closestZoom,
  fitting,
  fromMap,
  fanOut,
  kilometres,
  nearest,
  onMap,
  wrapped,
  type Box,
  type Stand,
} from './map-view';
import { MapWorker } from './map-worker';
import { PLACE_ICONS, distanceTexts, kindOf, type GuestPlace, type Position } from './places';
import { comesNear, endsOf, isRing, pointsOnMap, type OpenRoute, type Route } from './route';
import { UmgebungBadgeComponent } from './umgebung-badge.component';
import { fill, type UmgebungTexts } from './umgebung.texts';

type Library = Pick<typeof import('maplibre-gl'), 'Map' | 'getVersion' | 'setWorkerUrl'>;
/** Loaded only for a screen that can draw a map. */
export const MAP_LIBRARY = new InjectionToken<() => Promise<Library>>('MAP_LIBRARY', {
  factory: () => () => import('maplibre-gl'),
});

const MOVE_MS = 500;
const ALONE_ZOOM = 13;
const FIRST_ZOOM = 14.7;
const PLACE_ZOOM = 16;
/** Farther out there is nothing to see: the box has no map of it. */
const WIDEST_ZOOM = 3;
/** Around the finger, in rem. */
const FINGER = 0.5;
/** The dots of a route are small. */
const FINGER_ON_STOP = 1.25;

/** Of the pin at the end of a route; the stylesheet draws it like this. */
const END_SIZE = 2.25 / 3.5;

/** What a view keeps free for buttons, pins and names, in rem. */
const FREE_SMALL = { top: 12, right: 6.5, bottom: 6.25, left: 6.5 };
const FREE_ENLARGED = { top: 6, right: 13, bottom: 6.25, left: 10 };
/** The same around a route, whose pins and names are known. */
const FREE_ROUTE = { top: 5.75, right: 0.75, bottom: 2.75, left: 0.75 };
const FREE_ROUTE_ENLARGED = { top: 7.5, right: 13, bottom: 2.75, left: 1.5 };
/** The same around a tapped pin, which only has to be seen. */
const FREE_TAPPED = { top: 5.25, right: 1, bottom: 3, left: 1 };
/** Of the buttons at the bottom right, which the card may not cover. */
const BUTTONS = { width: 13, height: 14 };

interface Pin extends Position {
  /** Of the place, as it is opened by; of the end of a route one of its own. */
  readonly place: string;
  readonly name: string;
  /** The name as it stands on the map. */
  readonly lines: readonly string[];
  readonly icon: string;
  readonly look: 'plain' | 'recommended' | 'chosen' | 'end';
  /** The stop of the route it stands on. */
  readonly point: number | null;
  readonly recommended: boolean;
  readonly benefit: boolean;
  readonly stand: Stand;
  /** Beside its spot, in rem. */
  readonly x: number;
  readonly y: number;
}

interface TileId {
  readonly z: number;
  readonly x: number;
  readonly y: number;
}

/** What the map shows, to tell what of it has changed. */
interface Shown {
  readonly home: Position;
  readonly places: readonly GuestPlace[];
  readonly chosen: GuestPlace | undefined;
  readonly route: Route | null;
  /** Whose way it is; stays the same when the way changes. */
  readonly line: string | null;
  readonly enlarged: boolean;
  readonly start: Start;
}

/** What the first view shows: these places if there are any, else the nearest ones. */
interface Start {
  /** Their ids. */
  readonly stops: readonly string[];
}

/**
 * The places on the map of the box. Many pins are drawn into the map; the property and
 * what always stands out from the others are elements over it.
 */
@Component({
  selector: 'app-umgebung-map',
  imports: [NgIcon, UmgebungBadgeComponent],
  viewProviders: [
    provideIcons({
      phosphorArrowsOut,
      phosphorFlagFill,
      phosphorHouseFill,
      phosphorListBullets,
      phosphorMinus,
      phosphorPlus,
    }),
  ],
  templateUrl: './umgebung-map.component.html',
  styleUrl: './umgebung-map.component.css',
})
export class UmgebungMapComponent {
  /** Of the map on the box; another one replaces the tiles and nothing else. */
  readonly version = input.required<string>();
  readonly home = input.required<Position>();
  /** Those of the chosen filters. */
  readonly places = input.required<readonly GuestPlace[]>();
  readonly chosen = input.required<GuestPlace | undefined>();
  /** Of a line at the chosen stop: once it is ready the map shows it alone. */
  readonly route = input.required<OpenRoute | null>();
  readonly enlarged = input.required<boolean>();
  /** A new value takes the map back to its first view. */
  readonly start = input.required<Start>();
  /** When the box last answered: tiles that failed are then worth another try. */
  readonly answeredAt = input.required<number | null>();
  readonly texts = input.required<UmgebungTexts>();

  /** The id of the place the guest tapped. */
  readonly opened = output<string>();
  /** Nothing is chosen any more. */
  readonly closed = output<void>();
  /** Back to the stop. */
  readonly routeClosed = output<void>();
  readonly enlarge = output<boolean>();
  /** There will be no map. */
  readonly failed = output<void>();

  private readonly library = inject(MAP_LIBRARY);
  private readonly worker = inject(MapWorker);
  private readonly files = inject(ModuleFiles);
  private readonly theme = inject(ModuleTheme);
  private readonly glyphs = Object.assign({}, ...injectNgIcons()) as Record<string, string>;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly canvas = viewChild.required<ElementRef<HTMLElement>>('canvas');
  private readonly overlay = viewChild.required<ElementRef<HTMLElement>>('overlay');
  /** In the order of `anchors`. */
  private readonly anchored = viewChildren<ElementRef<HTMLElement>>('anchored');

  private readonly map = signal<MapLibreMap | null>(null);
  /** The style is there: images and places can be added to it. */
  private readonly drawable = signal(false);
  private destroyed = false;
  private shown: Shown | null = null;
  /** The first view, a chosen place, or where the guest went. */
  private view: 'start' | 'place' | 'route' | 'free' = 'start';
  private tapped: string | null = null;
  /** The first view that gave way to the usual one. */
  private leftStart: Start | null = null;
  private dragged = false;
  /** Tiles that could not be had. */
  private missing: TileId[] = [];

  /** A cluster no zoom breaks up, spread out by a tap. */
  private readonly fan = linkedSignal<unknown, { at: Position; ids: readonly string[] } | null>({
    source: () => [this.places(), this.chosen(), this.enlarged()],
    computation: () => null,
  });

  /** Of the last movement: how the pins stand depends on it. */
  private readonly zoomed = signal(ALONE_ZOOM);
  private readonly centred = signal<Position | null>(null);

  /** The clusters and single places the map has drawn. */
  private readonly crowd = signal<readonly (Position & { readonly cluster: boolean })[]>([], {
    equal: (one, other) => JSON.stringify(one) === JSON.stringify(other),
  });

  private readonly way = computed(() => this.route()?.route ?? null);

  /** The stop of the route the guest tapped, whose name shows whatever it covers. */
  protected readonly pointed = linkedSignal<
    unknown,
    (Position & { point: number; name: string; x: number; above: boolean }) | null
  >({
    source: () => [this.way(), this.enlarged()],
    computation: () => null,
  });

  /** How the pins of the route stand, and the names of its stops. */
  private readonly arranged = computed(() => {
    const way = this.way();
    const chosen = this.chosen();
    const zoom = this.zoomed();
    const centre = this.centred();
    if (way === null || !chosen) {
      return null;
    }
    const { x, y } = onMap(centre ?? this.home(), zoom, this.rem());
    const { width, height } = this.room();
    const seen = {
      left: x - width / 2,
      right: x + width / 2,
      top: y - height / 2,
      bottom: y + height / 2,
    };
    return this.arrangeWay(way, chosen, zoom, centre && seen);
  });

  private arrangeWay(way: Route, chosen: GuestPlace, zoom: number, seen: Box | null) {
    const { points, here } = way;
    const at = (position: Position) => onMap(position, zoom, this.rem());
    const pin = (point: number): Pin => ({
      ...points[point]!.at!,
      place: point === here ? chosen.id : `end ${point}`,
      name: points[point]!.name,
      lines: way.ends.includes(point) ? wrapped(points[point]!.name).lines : [points[point]!.name],
      icon: point === here ? chosen.icon : 'phosphorFlagFill',
      look: point === here ? 'chosen' : 'end',
      point,
      recommended: false,
      benefit: false,
      stand: { turn: 0, arm: 0, name: null },
      x: 0,
      y: 0,
    });
    const shown = pointsOnMap(way);
    const pins = [...new Set([...way.ends, here])].filter((i) => shown.includes(i)).map(pin);
    const pinned = pins.map(({ point }) => point);
    const pointed = this.pointed()?.point;
    const { stands, sides, whole } = arrangeRoute(
      pins.map((pin) => ({
        ...at(pin),
        name: pin.lines,
        first: way.ends.includes(pin.point!),
        size: pin.look === 'end' ? END_SIZE : 1,
      })),
      { ...at(this.home()), name: this.texts().home },
      shown.map((point) => ({
        ...at(points[point]!.at!),
        name: pinned.includes(point) || point === pointed ? null : points[point]!.name,
      })),
      seen,
    );
    return {
      whole,
      pins: pins.map((pin, i) => ({
        ...pin,
        stand: { ...stands[i]!, ...(pin.point === pointed && { name: null }) },
      })),
      stops: shown.map((point, i) => ({
        point,
        ...points[point]!.at!,
        name: points[point]!.name,
        side: sides[i]!,
        tapped: point === pointed,
      })),
    };
  }

  /** The map, in rem. */
  private room(): { width: number; height: number } {
    const { width, height } = this.host.getBoundingClientRect();
    return { width: width / this.rem(), height: height / this.rem() };
  }

  protected readonly pins = computed<Pin[]>(() => {
    const arranged = this.arranged();
    if (arranged) {
      return arranged.pins;
    }
    const home = this.home();
    const chosen = this.chosen();
    const fan = this.fan();
    const enlarged = this.enlarged();
    const others = this.places().filter(
      (place) =>
        place.id !== chosen?.id &&
        (place.recommended || place.category === 'stops' || atHome(place, home)),
    );
    const standing = [...(chosen ? [chosen] : []), ...others];
    const at = (position: Position) => onMap(position, this.zoomed(), this.rem());
    const stands = arrange(
      standing.map((place) => ({
        ...at(place),
        first: place === chosen,
        // the chosen one's is in the info card
        name: (
          enlarged
            ? place !== chosen && (place.recommended || place.category === 'stops')
            : place === chosen
        )
          ? place.name
          : null,
      })),
      { ...at(home), name: this.texts().home },
      this.crowd().map((one) => ({ ...at(one), cluster: one.cluster })),
    );
    const pin = (place: GuestPlace, rest: Partial<Pin>): Pin => ({
      place: place.id,
      name: place.name,
      lines: [place.name],
      lat: place.lat,
      lon: place.lon,
      icon: place.icon,
      look: 'plain',
      point: null,
      recommended: place.recommended,
      benefit: place.benefit !== null,
      stand: { turn: 0, arm: 0, name: null },
      x: 0,
      y: 0,
      ...rest,
    });
    const pins = standing.map((place, i) =>
      pin(place, {
        look: place === chosen ? 'chosen' : place.recommended ? 'recommended' : 'plain',
        stand: stands[i]!,
      }),
    );
    const spots = fanOut(fan?.ids.length ?? 0);
    for (const [i, id] of (fan?.ids ?? []).entries()) {
      const place = this.places().find((place) => place.id === id);
      if (place) {
        pins.push({ ...pin(place, { ...spots[i] }), ...fan!.at });
      }
    }
    return pins;
  });

  /** The info card, beside the chosen pin. */
  protected readonly card = computed(() => {
    const place = this.chosen();
    return place && this.enlarged() && this.route() === null
      ? {
          ...place,
          category: kindOf(place, this.texts()),
          distance: distanceTexts(this.texts())(place.distance),
        }
      : null;
  });
  protected readonly cardLeft = signal(false);

  /** Of an open route, at the top of the enlarged map: beside the stop it would hide the way. */
  protected readonly routeCard = computed(() => {
    const open = this.route();
    if (open === null || !this.enlarged()) {
      return null;
    }
    const texts = this.texts();
    const { line, state, route } = open;
    const ends = route && endsOf(route);
    return {
      line,
      title:
        route === null || ends === null
          ? fill(texts.lineNamed, { line })
          : isRing(route)
            ? fill(texts.ringLine, { end: ends })
            : ends,
      note:
        state === 'ready'
          ? texts.schematic
          : state === 'loading'
            ? texts.routeLoading
            : texts.routeUnavailable,
    };
  });

  /** Where the elements over the map belong: the property, the pins, the info card. */
  private readonly anchors = computed<Position[]>(() => {
    const last = this.card() ?? this.pointed();
    return [this.home(), ...this.pins(), ...(last ? [last] : [])];
  });

  private readonly drawn = computed(() => {
    if (this.arranged()) {
      return [];
    }
    const standing = new Set(this.pins().map(({ place }) => place));
    return this.places().filter(({ id }) => !standing.has(id));
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.map()?.remove();
    });
    afterNextRender(() => void this.create());

    afterRenderEffect(() => {
      this.theme.current();
      const map = this.map();
      if (map && this.drawable()) {
        this.paint(map);
      }
    });
    afterRenderEffect(() => {
      const map = this.map();
      const features = this.drawn().map(({ id, lat, lon, icon, benefit }) => ({
        type: 'Feature' as const,
        properties: { id, image: imageName(icon, benefit !== null) },
        geometry: { type: 'Point' as const, coordinates: [lon, lat] },
      }));
      if (map && this.drawable()) {
        const source = map.getSource<GeoJSONSource>(PLACES);
        source?.setData({ type: 'FeatureCollection', features });
      }
    });
    afterRenderEffect(() => {
      const map = this.map();
      const features = this.routeFeatures();
      if (map && this.drawable()) {
        map.getSource<GeoJSONSource>(ROUTE)?.setData({ type: 'FeatureCollection', features });
      }
    });
    afterRenderEffect(() => {
      const tiles = this.tiles();
      const map = this.map();
      if (map && this.drawable()) {
        untracked(() => this.exchange(map, tiles));
      }
    });
    afterRenderEffect(() => {
      this.answeredAt();
      const map = this.map();
      if (map && this.missing.length > 0) {
        this.retry(map);
      }
    });
    afterRenderEffect(() => {
      const map = this.map();
      this.map()?.getCanvas().setAttribute('aria-label', this.texts().map);
      this.anchors();
      this.anchored();
      if (map) {
        this.place(map);
      }
    });
    // last: it measures the info card in its place
    afterRenderEffect(() => {
      const map = this.map();
      const shown = {
        home: this.home(),
        places: this.places(),
        chosen: this.chosen(),
        route: this.way(),
        line: this.way() && this.route()!.line,
        enlarged: this.enlarged(),
        start: this.start(),
      };
      if (map) {
        untracked(() => this.follow(map, shown));
      }
    });
  }

  protected zoom(by: number): void {
    this.view = 'free';
    this.map()?.easeTo({ zoom: Math.round((this.map()!.getZoom() + by) * 2) / 2 });
  }

  protected toHome(): void {
    const map = this.map();
    const way = this.way();
    if (map && way) {
      // whatever led there, the way of a line starts with all of it
      this.view = 'route';
      this.toRoute(map, way, true, true);
    } else if (map) {
      this.view = 'start';
      this.leftStart = this.start();
      this.toStart(map, true);
    }
  }

  protected toList(): void {
    this.closed.emit();
    this.enlarge.emit(false);
  }

  protected toStop(): void {
    this.routeClosed.emit();
    this.enlarge.emit(false);
  }

  /** A long arm runs below the pins it passes. */
  protected level({ stand }: Pin): number {
    return -Math.round(stand.arm);
  }

  protected tap(event: Event, pin: Pin): void {
    event.stopPropagation(); // the map would look for a place below
    if (this.dragged) {
      return;
    }
    if (pin.point === null) {
      this.choose(pin.place);
    } else {
      const told = pin.stand.name !== null && (pin.look !== 'end' || wrapped(pin.name).whole);
      this.point(told ? null : pin.point);
    }
  }

  /** Shows the name of a stop of the route, within the map also at its edge. */
  private point(point: number | null): void {
    const stop = point === null ? null : this.way()?.points[point];
    if (!stop?.at || point === null) {
      this.pointed.set(null);
      return;
    }
    const rem = this.rem();
    const { width, height } = this.host.getBoundingClientRect();
    const { x, y } = this.map()!.project([stop.at.lon, stop.at.lat]);
    const half = (Math.min(18, stop.name.length * 0.56 + 1.1) / 2 + 0.75) * rem;
    const within = Math.min(Math.max(x, half), width - half);
    this.pointed.set({
      ...stop.at,
      point,
      name: stop.name,
      x: (within - x) / rem,
      above: y > height - 6 * rem,
    });
  }

  private readonly routeFeatures = computed(() => {
    const way = this.way();
    const stops = this.arranged()?.stops ?? [];
    const lonLat = ({ lat, lon }: Position) => [lon, lat];
    return [
      ...(way?.legs ?? []).map((leg) => ({
        type: 'Feature' as const,
        properties: {},
        geometry: {
          type: 'LineString' as const,
          coordinates: leg.map((point) => lonLat(way!.points[point]!.at!)),
        },
      })),
      ...stops.map((stop) => ({
        type: 'Feature' as const,
        properties: {
          point: stop.point,
          name: stop.name,
          tapped: stop.tapped,
          ...(stop.side && nameBeside(stop.side)),
        },
        geometry: { type: 'Point' as const, coordinates: lonLat(stop) },
      })),
    ];
  });

  private readonly tiles = computed(() =>
    this.files.address('umgebung', this.version(), '{z}-{x}-{y}'),
  );
  private asked = '';

  private async create(): Promise<void> {
    try {
      const { Map, getVersion, setWorkerUrl } = await this.library();
      if (this.destroyed) {
        return;
      }
      setWorkerUrl(await this.worker.address(getVersion()));
      if (this.destroyed) {
        return;
      }
      const { lat, lon } = this.home();
      this.asked = this.tiles();
      const map = new Map({
        container: this.canvas().nativeElement,
        style: mapStyle(this.colors(), this.asked, this.rem()),
        center: [lon, lat],
        zoom: ALONE_ZOOM,
        minZoom: WIDEST_ZOOM,
        maxZoom: CLOSEST,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        boxZoom: false,
        renderWorldCopies: false,
        transformRequest: this.files.request,
        // where the box has no finer tiles the map stops earlier
        transformCameraUpdate: ({ center, zoom }) => ({
          zoom: Math.min(zoom, this.closest({ lat: center.lat, lon: center.lng })),
        }),
      });
      map.touchZoomRotate.disableRotation();
      map.keyboard.disableRotation();
      // the elements over the map belong into it: a swipe may start on one of them
      map.getCanvasContainer().append(this.overlay().nativeElement);
      map.on('style.load', () => this.drawable.set(true));
      map.on('move', () => this.place(map));
      map.on('movestart', ({ originalEvent }) => {
        if (originalEvent) {
          this.view = 'free';
        }
      });
      map.on('zoomstart', () => this.fan.set(null));
      map.on('moveend', () => {
        const { lat, lng } = map.getCenter();
        this.zoomed.set(map.getZoom());
        this.centred.set({ lat, lon: lng });
      });
      map.on('idle', () => this.crowd.set(crowdOf(map)));
      map.on('mousedown', () => (this.dragged = false));
      map.on('dragstart', () => (this.dragged = true));
      map.on('click', (event) => void this.find(map, event));
      // one the box does not have is no error
      map.on('error', (event: object) => {
        const { tile } = event as { tile?: { tileID: { canonical: TileId } } };
        if (tile) {
          this.missing.push(tile.tileID.canonical);
        }
      });
      this.map.set(map);
    } catch {
      if (!this.destroyed) {
        this.failed.emit();
      }
    }
  }

  private closest(at: Position): number {
    return closestZoom(kilometres(this.home(), at));
  }

  private colors(): MapColors {
    return mapColors(getComputedStyle(this.host));
  }

  /** In pixels. */
  private readonly rem = computed(() => parseFloat(getComputedStyle(this.host).fontSize) || 16);

  private exchange(map: MapLibreMap, tiles: string): void {
    if (tiles !== this.asked) {
      this.asked = tiles;
      map.getSource<VectorTileSource>(TILES)?.setTiles([tiles]);
      this.retry(map);
    }
  }

  /**
   * Names each tile: when MapLibre reloads the whole source, failed ones wait for a
   * request that has ended long ago, and their part of the map stays blank.
   */
  private retry(map: MapLibreMap): void {
    const missing = this.missing;
    this.missing = [];
    map.refreshTiles(TILES, missing);
  }

  /** Images, and the colours of the theme. */
  private paint(map: MapLibreMap): void {
    const style = getComputedStyle(this.host);
    const token = (name: string) => style.getPropertyValue(name).trim();
    const painter = pinPainter(
      {
        fill: token('--color-map-pin'),
        ink: token('--color-text-primary'),
        benefit: token('--color-benefit-background'),
        benefitInk: token('--color-benefit-text'),
        shadow: token('--color-map-shadow'),
      },
      this.rem(),
    );
    const images: [string, MapImage][] = [[CLUSTER_IMAGE, painter.cluster()]];
    for (const icon of PLACE_ICONS) {
      for (const benefit of [false, true]) {
        const badge = benefit ? this.glyphs['phosphorPercent']! : null;
        images.push([imageName(icon, benefit), painter.pin(this.glyphs[icon]!, badge)]);
      }
    }
    for (const [name, { data, pixelRatio }] of images) {
      if (map.hasImage(name)) {
        map.updateImage(name, data);
      } else {
        map.addImage(name, data, { pixelRatio });
      }
    }
    for (const { id, paint } of mapStyle(this.colors(), '', this.rem()).layers) {
      for (const [property, value] of Object.entries(paint ?? {})) {
        if (property.endsWith('-color')) {
          map.setPaintProperty(id, property as 'line-color', value as string);
        }
      }
    }
  }

  /** Moves the elements along with the map. */
  private place(map: MapLibreMap): void {
    const anchors = untracked(this.anchors);
    const round = map.isMoving() ? (n: number) => n : Math.round;
    for (const [i, { nativeElement }] of untracked(this.anchored).entries()) {
      const anchor = anchors[i];
      if (anchor) {
        const { x, y } = map.project([anchor.lon, anchor.lat]);
        nativeElement.style.translate = `${round(x)}px ${round(y)}px`;
      }
    }
  }

  private choose(id: string): void {
    this.tapped = id;
    this.opened.emit(id);
  }

  private async find(map: MapLibreMap, { point: { x, y } }: MapMouseEvent): Promise<void> {
    this.fan.set(null);
    const way = this.way();
    const reach = (way ? FINGER_ON_STOP : FINGER) * this.rem();
    const away = ({ geometry }: MapGeoJSONFeature) => {
      const at = map.project(coordinates(geometry));
      return Math.hypot(at.x - x, at.y - y);
    };
    const found = map
      .queryRenderedFeatures(
        [
          [x - reach, y - reach],
          [x + reach, y + reach],
        ],
        { layers: way ? [ROUTE_STOPS] : [CLUSTERS, PLACES] },
      )
      .sort((one, other) => away(one) - away(other))[0];
    if (way) {
      this.point(found ? Number(found.properties['point']) : null);
      return;
    }
    if (!found) {
      return;
    }
    const cluster = found.properties['cluster_id'] as number | undefined;
    if (cluster === undefined) {
      this.choose(String(found.properties['id']));
      return;
    }
    const source = map.getSource<GeoJSONSource>(PLACES)!;
    const [lon, lat] = coordinates(found.geometry);
    try {
      const zoom = await source.getClusterExpansionZoom(cluster);
      if (zoom <= this.closest({ lat, lon })) {
        this.view = 'free';
        map.easeTo({ center: [lon, lat], zoom, duration: MOVE_MS });
        return;
      }
      const leaves = await source.getClusterLeaves(cluster, Infinity, 0);
      this.fan.set({
        at: { lat, lon },
        ids: leaves.map((leaf) => String(leaf.properties?.['id'])),
      });
    } catch {
      // the places have changed since the tap
    }
  }

  /** Takes the map to what has changed, unless the guest has gone elsewhere. */
  private follow(map: MapLibreMap, now: Shown): void {
    const was = this.shown;
    this.shown = now;
    const resized = now.enlarged !== was?.enlarged;
    const restarted = now.start !== was?.start || kilometres(now.home, was?.home ?? now.home) > 0;
    const rechosen = now.chosen?.id !== was?.chosen?.id;
    const rerouted = now.line !== (was?.line ?? null);
    const byTap = rechosen && now.chosen !== undefined && now.chosen.id === this.tapped;
    this.tapped = null;
    if (resized) {
      map.resize();
    }
    if (restarted && !now.chosen) {
      this.view = 'start';
    } else if (rerouted) {
      this.view = now.route ? 'route' : 'place';
    } else if (rechosen) {
      if (now.chosen) {
        this.view = byTap ? 'free' : 'place';
      } else if (this.view === 'place') {
        this.view = 'start'; // only the choice had led away from it
      }
    }
    if (this.view === 'route' && now.route && (resized || now.route !== was?.route)) {
      this.toRoute(map, now.route, !resized);
    } else if (
      this.view === 'start' &&
      (restarted || resized || rechosen || now.places !== was?.places)
    ) {
      this.toStart(map, !resized);
    } else if (this.view === 'place' && now.chosen && (resized || rechosen || rerouted)) {
      this.toPlace(map, now.chosen, !resized);
    }
    if (now.chosen && !now.route && (resized || byTap)) {
      this.reveal(map, now.chosen);
    }
  }

  private padding(): { top: number; right: number; bottom: number; left: number } {
    const rem = this.rem();
    const { top, right, bottom, left } = this.enlarged() ? FREE_ENLARGED : FREE_SMALL;
    return { top: top * rem, right: right * rem, bottom: bottom * rem, left: left * rem };
  }

  private around(map: MapLibreMap, places: readonly Position[], maxZoom: number) {
    const lats = places.map(({ lat }) => lat);
    const lons = places.map(({ lon }) => lon);
    return map.cameraForBounds(
      [
        [Math.min(...lons), Math.min(...lats)],
        [Math.max(...lons), Math.max(...lats)],
      ],
      { padding: this.padding(), maxZoom },
    );
  }

  /** The property and the places nearest to it, or those it was opened for. */
  private toStart(map: MapLibreMap, animated: boolean): void {
    const home = this.home();
    const start = this.start();
    const wanted = this.places().filter(({ id }) => start.stops.includes(id));
    const places = wanted.length && start !== this.leftStart ? wanted : nearest(this.places());
    const camera = this.around(map, [home, ...places], places.length ? FIRST_ZOOM : ALONE_ZOOM);
    this.go(map, camera, animated);
  }

  /** All of it, with room for the pins and their names. */
  private toRoute(
    map: MapLibreMap,
    route: Route,
    animated: boolean,
    withHome = comesNear(route, this.home()),
  ): void {
    const chosen = this.chosen()!;
    const rem = this.rem();
    const { width, height } = this.room();
    const { top, right, bottom, left } = this.enlarged() ? FREE_ROUTE_ENLARGED : FREE_ROUTE;
    const { zoom, whole } = fitting(
      (zoom) => this.arrangeWay(route, chosen, zoom, null).whole[withHome ? 'withHome' : 'alone'],
      { width: width - left - right, height: height - top - bottom },
      FIRST_ZOOM,
    );
    const middle = {
      x: (whole.left + whole.right + right - left) / 2,
      y: (whole.top + whole.bottom + bottom - top) / 2,
    };
    const { lat, lon } = fromMap(middle, zoom, rem);
    this.go(map, { center: { lat, lng: lon }, zoom }, animated);
  }

  /** The place, with the property as long as that tells something. */
  private toPlace(map: MapLibreMap, place: GuestPlace, animated: boolean): void {
    const km = kilometres(this.home(), place);
    const both = this.around(map, [this.home(), place], PLACE_ZOOM);
    const far = km > OVERVIEW_KM;
    if (both?.zoom !== undefined && both.zoom > (far ? WIDEST_ZOOM : ALONE_ZOOM)) {
      this.go(map, both, animated);
    } else {
      const zoom = far ? WIDEST_ZOOM + 2 : Math.min(ALONE_ZOOM + 1, closestZoom(km) - 1);
      this.go(map, { center: { lat: place.lat, lng: place.lon }, zoom }, animated);
    }
  }

  private go(
    map: MapLibreMap,
    camera: ReturnType<MapLibreMap['cameraForBounds']>,
    animated: boolean,
  ): void {
    if (!camera?.center) {
      return;
    }
    const { width, height } = this.host.getBoundingClientRect();
    const { x, y } = map.project(camera.center);
    // from far away the map on the way there would only cost time
    if (animated && Math.hypot(x - width / 2, y - height / 2) < 2 * (width + height)) {
      map.easeTo({ ...camera, duration: MOVE_MS });
    } else {
      map.jumpTo(camera);
    }
  }

  /** Moves the map no more than it takes to see the pin, or its info card. */
  private reveal(map: MapLibreMap, place: Position): void {
    const rem = this.rem();
    const { width, height } = this.host.getBoundingClientRect();
    const { x, y } = map.project([place.lon, place.lat]);
    // of what has to be seen, from the tip of the pin
    const box = { left: -2, right: 2, top: -5, bottom: 1 };
    if (this.enlarged()) {
      const card = this.host.querySelector<HTMLElement>('.card');
      const beside = 2.5 + (card?.offsetWidth ?? 0) / rem;
      const left = x + (beside + FREE_TAPPED.right) * rem > width && x > width / 2;
      this.cardLeft.set(left);
      box[left ? 'left' : 'right'] = left ? -beside : beside;
      box.top = Math.min(box.top, 1 - (card?.offsetHeight ?? 0) / rem);
    } else {
      const { turn, arm, name } = this.pins()[0]!.stand;
      const angle = (turn * Math.PI) / 180;
      const head = { x: arm * Math.sin(angle), y: -arm * Math.cos(angle) };
      const label = this.host.querySelector<HTMLElement>('.pin--chosen .map__name');
      const half = (label?.offsetWidth ?? 0) / 2 / rem;
      box.left = Math.min(head.x - 2.5, (name?.x ?? 0) - half);
      box.right = Math.max(head.x + 2.5, (name?.x ?? 0) + half);
      box.top = Math.min(head.y - 2.5, name?.y ?? 0);
      box.bottom = Math.max(head.y + 2, (name?.y ?? 0) + 1.9);
    }
    const right = x + box.right * rem;
    const covered = this.enlarged() && right > width - BUTTONS.width * rem;
    const bottom = covered ? BUTTONS.height : FREE_TAPPED.bottom;
    const by = (from: number, to: number, low: number, high: number) =>
      from < low ? from - low : to > high ? Math.min(to - high, from - low) : 0;
    const move: [number, number] = [
      by(x + box.left * rem, right, FREE_TAPPED.left * rem, width - FREE_TAPPED.right * rem),
      by(y + box.top * rem, y + box.bottom * rem, FREE_TAPPED.top * rem, height - bottom * rem),
    ];
    if (move[0] !== 0 || move[1] !== 0) {
      map.panBy(move, { duration: MOVE_MS });
    }
  }
}

function imageName(icon: string, benefit: boolean): string {
  return benefit ? `${icon} benefit` : icon;
}

function crowdOf(map: MapLibreMap): (Position & { cluster: boolean })[] {
  return map.querySourceFeatures(PLACES).map(({ geometry, properties }) => {
    const [lon, lat] = coordinates(geometry);
    return { lat, lon, cluster: 'cluster_id' in properties };
  });
}

/** Of a point. */
function coordinates(geometry: MapGeoJSONFeature['geometry']): [number, number] {
  return (geometry as unknown as { coordinates: [number, number] }).coordinates;
}
