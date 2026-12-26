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
import { easeMove } from '../../core/modules/motion';
import { pinPainter, type MapImage } from './map-images';
import {
  ASIDE,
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
  add,
  arrange,
  arrangeRoute,
  atHome,
  closestZoom,
  fitting,
  keptAcross,
  fromMap,
  fanBeside,
  fanOut,
  hidden,
  kilometres,
  nearest,
  onMap,
  standTo,
  wrapped,
  type Box,
  type Side,
  type Stand,
} from './map-view';
import { MapWorker } from './map-worker';
import { PLACE_ICONS, distanceTexts, kindOf, type GuestPlace, type Position } from './places';
import { comesNear, endsOf, isRing, pointsOnMap, type OpenRoute, type Route } from './route';
import { SurroundingsBadgeComponent } from './surroundings-badge.component';
import { fill, type SurroundingsTexts } from './surroundings.texts';

type Library = Pick<typeof import('maplibre-gl'), 'Map' | 'getVersion' | 'setWorkerUrl'>;
/** Loaded only for a screen that can draw a map. */
export const MAP_LIBRARY = new InjectionToken<() => Promise<Library>>('MAP_LIBRARY', {
  factory: () => () => import('maplibre-gl'),
});

/** The same again must not touch the map: it would come to rest anew. */
const SAME = {
  equal: (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other),
};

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

/** A cluster beside the property, which would hide it. */
interface Group extends Position {
  /** Lasts as long as it is made up of the same places. */
  readonly key: string;
  /** For the map, which numbers them anew with every change of the places. */
  readonly id: number;
  readonly count: number;
  readonly stand: Stand;
}

/** What the map shows once it neither moves nor grows: the middle of its place. */
interface Camera extends Position {
  readonly zoom: number;
}

interface Offset {
  readonly x: number;
  readonly y: number;
}

interface Size {
  readonly width: number;
  readonly height: number;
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

interface Cluster {
  readonly cluster: number;
  readonly count: number;
}

interface Rest {
  readonly zoom: number;
  readonly centre: Position | null;
  /** The clusters and single places the map has drawn. */
  readonly crowd: readonly (Position & (Cluster | { readonly place: string }))[];
  /** Of which places. */
  readonly of: string;
  /** Counts the choices it has come to rest after. */
  readonly round: number;
}

/** What the pins depend on. */
interface Setting {
  readonly home: Position;
  readonly places: readonly GuestPlace[];
  readonly chosen: GuestPlace | undefined;
  readonly way: Route | null;
  readonly enlarged: boolean;
  readonly rest: Rest;
  readonly pointed: number | null;
}

interface Scene {
  readonly pins: readonly Pin[];
  readonly groups: readonly Group[];
  /** Of the route. */
  readonly stops: readonly (Position & {
    readonly point: number;
    readonly name: string;
    readonly side: Side | null;
    readonly tapped: boolean;
  })[];
  /** Why the chosen pin stays as it is until the map rests. */
  readonly held: 'choice' | 'way' | null;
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
  selector: 'app-surroundings-map',
  imports: [NgIcon, SurroundingsBadgeComponent],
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
  templateUrl: './surroundings-map.component.html',
  styleUrl: './surroundings-map.component.css',
})
export class SurroundingsMapComponent {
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
  readonly texts = input.required<SurroundingsTexts>();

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
  private readonly window = viewChild.required<ElementRef<HTMLElement>>('window');
  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly controls = viewChild.required<ElementRef<HTMLElement>>('controls');
  private readonly canvas = viewChild.required<ElementRef<HTMLElement>>('canvas');
  private readonly overlay = viewChild.required<ElementRef<HTMLElement>>('overlay');
  /** In the order of `anchors`. */
  private readonly anchored = viewChildren<ElementRef<HTMLElement>>('anchored');

  private readonly map = signal<MapLibreMap | null>(null);
  /** The style is there: images and places can be added to it. */
  private readonly drawable = signal(false);
  private readonly destroying = inject(DestroyRef);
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

  /** A cluster no zoom breaks up, spread out by a tap, with its middle beside its spot if it has to be. */
  private readonly fan = linkedSignal<
    unknown,
    { at: Position; ids: readonly string[]; middle: Offset | null } | null
  >({
    source: () => [this.places(), this.chosen(), this.enlarged()],
    computation: () => null,
  });

  /** The map as it last came to rest: how the pins stand depends on it. */
  private readonly rest = signal<Rest>(
    { zoom: ALONE_ZOOM, centre: null, crowd: [], of: '', round: 0 },
    SAME,
  );
  /** The place the map has, and what is drawn of it: more while it shrinks, both in pixels. */
  private size: Size = { width: 0, height: 0 };
  private staged: Size = this.size;
  /** The left edge on its way. */
  private growth: Animation | null = null;
  /** Where the map is on its way to. */
  private aim: Camera | null = null;
  /** `follow` is at work: where the map is in between does not count. */
  private steering = false;
  /** The map has moved or got other places, and not been drawn since. */
  private outdated = true;
  /** Drawn, but not yet looked at for the pins. */
  private unread = false;
  /** Something was chosen: once the map rests, its pin may have to turn. */
  private awaited = false;

  private readonly way = computed(() => this.route()?.route ?? null);

  /** The stop of the route the guest tapped, whose name shows whatever it covers. */
  protected readonly pointed = linkedSignal<
    unknown,
    (Position & { point: number; name: string; x: number; above: boolean }) | null
  >({
    source: () => [this.way(), this.enlarged()],
    computation: () => null,
  });

  /**
   * The pins, and the names of the stops of a route. A pin that has just been chosen
   * stays as it is until the map rests again, or it would turn for every step on the
   * way there; only a tap, which hardly moves the map, may turn it at once.
   */
  private readonly scene = linkedSignal<Setting, Scene>({
    source: () => ({
      home: this.home(),
      places: this.places(),
      chosen: this.chosen(),
      way: this.way(),
      enlarged: this.enlarged(),
      rest: this.rest(),
      pointed: this.pointed()?.point ?? null,
    }),
    computation: (now, previous) => {
      const { chosen, way, enlarged, places, rest } = now;
      const { source: was, value: before } = previous ?? {};
      const waited = before?.held ?? null;
      let held = rest.round === was?.rest.round ? waited : null;
      if ((way !== null) !== Boolean(was?.way)) {
        held = 'way';
      } else if (chosen?.id !== was?.chosen?.id || enlarged !== was?.enlarged) {
        held = chosen?.id === this.tapped ? null : 'choice';
      }
      const zoomed = was === undefined || Math.abs(rest.zoom - was.rest.zoom) > 0.01;
      const kept = (id: string): Stand | null => {
        const stand = before?.pins.find(({ place }) => place === id)?.stand ?? null;
        if (id !== chosen?.id) {
          return zoomed || places !== was?.places ? null : stand;
        }
        return stand && zoomed && !held && waited !== 'choice' ? keptAcross(stand) : stand;
      };
      const keptGroup = (key: string): Stand | null =>
        zoomed || places !== was?.places
          ? null
          : (before?.groups.find((group) => group.key === key)?.stand ?? null);
      return {
        held,
        ...(way && chosen
          ? {
              ...this.arrangeWay(
                way,
                chosen,
                rest.zoom,
                kept(chosen.id),
                this.seen(rest),
                held !== null,
              ),
              groups: [],
            }
          : { ...this.arrangePlaces(now, kept, keptGroup, held !== null), stops: [] }),
      };
    },
  });

  /** The part of the map in view, in rem. */
  private seen({ centre, zoom }: Rest): Box | null {
    if (centre === null) {
      return null;
    }
    const { x, y } = onMap(centre, zoom, this.rem());
    const { width, height } = this.room();
    return {
      left: x - width / 2,
      right: x + width / 2,
      top: y - height / 2,
      bottom: y + height / 2,
    };
  }

  private arrangeWay(
    way: Route,
    chosen: GuestPlace,
    zoom: number,
    kept: Stand | null,
    seen: Box | null = null,
    held = false,
  ) {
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
        ...(pin.look === 'chosen' && { kept, held }),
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

  private sizeNow(): Size {
    const { width, height } = this.host.getBoundingClientRect();
    return { width, height };
  }

  /** The map, in rem. */
  private room(): { width: number; height: number } {
    const { width, height } = this.sizeNow();
    return { width: width / this.rem(), height: height / this.rem() };
  }

  /** The chosen one comes first, but stands in the list where it did: a moved element would jump. */
  private arrangePlaces(
    { home, places, chosen, enlarged, rest }: Setting,
    kept: (id: string) => Stand | null,
    keptGroup: (key: string) => Stand | null,
    held: boolean,
  ): { pins: Pin[]; groups: Group[] } {
    const apart = places.filter(
      (place) =>
        place.id === chosen?.id ||
        place.recommended ||
        place.category === 'stops' ||
        atHome(place, home),
    );
    const others = apart.filter(({ id }) => id !== chosen?.id);
    const standing = [...(chosen ? [chosen] : []), ...others];
    const inOrder = chosen && others.length === apart.length ? [...others, chosen] : apart;
    const at = (position: Position) => onMap(position, rest.zoom, this.rem());
    // one that has just got its pin may still be among what the map had drawn; on the
    // way to another view that says nothing at all
    const drawn = rest.crowd.filter(
      (one) => 'cluster' in one || !standing.some((place) => place.id === one.place),
    );
    const property = { ...at(home), name: this.texts().home };
    // with another filter they are no more
    const groups = (rest.of === idsOf(places) ? drawn : [])
      .filter((one) => 'cluster' in one)
      .filter((one) => hidden(at(one), property))
      .map(({ lat, lon, cluster, count }) => ({
        key: `${lat.toFixed(5)} ${lon.toFixed(5)}`,
        lat,
        lon,
        id: cluster,
        count,
      }));
    const ids = groups.map(({ id }) => id);
    const inMap = drawn.filter((one) => !('cluster' in one && ids.includes(one.cluster)));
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
        kept: kept(place.id),
        held: held && place === chosen,
      })),
      property,
      held ? [] : inMap.map((one) => ({ ...at(one), cluster: 'cluster' in one })),
      groups.map((group) => ({ ...at(group), kept: keptGroup(group.key), held })),
    );
    return {
      pins: inOrder.map((place) => ({
        ...pinOf(place),
        look: place === chosen ? 'chosen' : place.recommended ? 'recommended' : 'plain',
        stand: stands[standing.indexOf(place)]!,
      })),
      groups: groups.map((group, i) => ({ ...group, stand: stands[standing.length + i]! })),
    };
  }

  protected readonly groups = computed(() => this.scene().groups);
  /** The map must not draw them as well. */
  private readonly hiddenIds = computed(() => this.scene().groups.map(({ id }) => id), SAME);

  protected readonly pins = computed<Pin[]>(() => {
    const { pins } = this.scene();
    const fan = this.way() ? null : this.fan();
    const spots = fanOut(fan?.ids.length ?? 0).map((spot) =>
      fan?.middle ? add(spot, fan.middle) : spot,
    );
    return [
      ...pins,
      ...(fan?.ids ?? []).flatMap((id, i) => {
        const place = this.places().find((place) => place.id === id);
        const spot = spots[i]!;
        const stand = fan!.middle ? standTo(spot) : UPRIGHT;
        return place ? [{ ...pinOf(place), ...spot, ...fan!.at, stand }] : [];
      }),
    ];
  });
  protected readonly chosenPin = computed(() => this.pins().find(({ look }) => look === 'chosen'));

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

  /** Where the elements over the map belong: the property, the pins, the groups, the info card. */
  private readonly anchors = computed<Position[]>(() => {
    const last = this.card() ?? this.pointed();
    return [this.home(), ...this.pins(), ...this.groups(), ...(last ? [last] : [])];
  });

  /** What the map draws itself. */
  private readonly drawn = computed(() => {
    if (this.way() !== null && this.chosen()) {
      return [];
    }
    const standing = new Set(this.pins().map(({ place }) => place));
    return this.places()
      .filter(({ id }) => !standing.has(id))
      .map(({ id, lat, lon, icon, benefit }) => ({
        type: 'Feature' as const,
        properties: { id, image: imageName(icon, benefit !== null) },
        geometry: { type: 'Point' as const, coordinates: [lon, lat] },
      }));
  }, SAME);

  constructor() {
    this.destroying.onDestroy(() => {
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
      const features = this.drawn();
      if (map && this.drawable()) {
        const source = map.getSource<GeoJSONSource>(PLACES);
        source?.setData({ type: 'FeatureCollection', features });
      }
    });
    afterRenderEffect(() => {
      const map = this.map();
      const aside = this.hiddenIds();
      if (map && this.drawable()) {
        map.removeFeatureState({ source: PLACES });
        aside.forEach((id) => map.setFeatureState({ source: PLACES, id }, { [ASIDE]: true }));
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
      this.go(map, this.toRoute(way, true), MOVE_MS);
    } else if (map) {
      this.view = 'start';
      this.leftStart = this.start();
      this.go(map, this.toStart(map), MOVE_MS);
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
  protected level({ stand }: { stand: Stand }): number {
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

  protected named({ count }: Group): string {
    return fill(this.texts().places, { n: String(count) });
  }

  protected tapGroup(event: Event, { id, lat, lon }: Group): void {
    event.stopPropagation();
    if (!this.dragged) {
      this.fan.set(null);
      void this.open(this.map()!, id, { lat, lon }, true);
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
    const { width, height } = this.size;
    const at = this.map()!.project([stop.at.lon, stop.at.lat]);
    const [x, y] = [at.x - this.aside(), at.y];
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
    const { stops } = this.scene();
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
  }, SAME);

  private readonly tiles = computed(() =>
    this.files.address('surroundings', this.version(), '{z}-{x}-{y}'),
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
      this.size = this.sizeNow();
      this.staged = this.size;
      const map = new Map({
        container: this.canvas().nativeElement,
        style: mapStyle(this.colors(), this.asked, this.rem()),
        center: [lon, lat],
        zoom: ALONE_ZOOM,
        minZoom: WIDEST_ZOOM,
        maxZoom: CLOSEST,
        attributionControl: false,
        trackResize: false,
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
      map.on('move', () => {
        this.outdated = true;
        this.place(map);
      });
      map.on('movestart', ({ originalEvent }) => {
        if (originalEvent) {
          this.view = 'free';
        }
      });
      map.on('zoomstart', () => this.fan.set(null));
      map.on('moveend', () => {
        this.aim = null;
        this.place(map);
        // the map may be drawing just now, and cannot do so twice at once
        queueMicrotask(() => this.fit(map));
      });
      map.on('sourcedata', ({ sourceId }) => {
        this.outdated ||= sourceId === PLACES;
      });
      // only then the places of the new zoom are asked for, and those of the old one gone
      map.on('render', () => {
        if (this.outdated) {
          this.outdated = false;
          this.unread = true;
        }
        if (this.unread) {
          this.settle(map);
        }
      });
      map.on('idle', () => this.settle(map));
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
      const observer = new ResizeObserver(() => this.adapt(map));
      observer.observe(this.host);
      this.destroying.onDestroy(() => observer.disconnect());
      this.map.set(map);
    } catch {
      if (!this.destroyed) {
        this.failed.emit();
      }
    }
  }

  /** Once the map rests and has clustered the places for its zoom: both at once, or pins would turn twice. */
  private settle(map: MapLibreMap): void {
    const steady = !this.steering && !this.growth && this.aside() === 0 && !map.isMoving();
    if (!steady || this.outdated || !map.isSourceLoaded(PLACES)) {
      return;
    }
    this.unread = false;
    const { lat, lng } = map.getCenter();
    const round = this.rest().round + Number(this.awaited);
    this.awaited = false;
    const centre = { lat, lon: lng };
    this.rest.set({
      zoom: map.getZoom(),
      centre,
      crowd: crowdOf(map),
      of: idsOf(this.places()),
      round,
    });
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
      .filter(({ properties }) => !this.hiddenIds().includes(properties['cluster_id'] as number))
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
    const [lon, lat] = coordinates(found.geometry);
    await this.open(map, cluster, { lat, lon }, false);
  }

  /**
   * Zooms in until a cluster breaks up, or spreads it out.
   *
   * @param aside it stands beside the property, where its places then have to be as well
   */
  private async open(
    map: MapLibreMap,
    cluster: number,
    { lat, lon }: Position,
    aside: boolean,
  ): Promise<void> {
    const source = map.getSource<GeoJSONSource>(PLACES)!;
    try {
      const zoom = await source.getClusterExpansionZoom(cluster);
      if (zoom <= this.closest({ lat, lon })) {
        this.view = 'free';
        this.go(map, { lat, lon, zoom }, MOVE_MS);
        return;
      }
      const leaves = await source.getClusterLeaves(cluster, Infinity, 0);
      const at = (position: Position) => onMap(position, map.getZoom(), this.rem());
      const property = { ...at(this.home()), name: this.texts().home };
      this.fan.set({
        at: { lat, lon },
        ids: leaves.map((leaf) => String(leaf.properties?.['id'])),
        middle: aside ? fanBeside(at({ lat, lon }), property, leaves.length) : null,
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
    this.awaited ||= rechosen || rerouted || resized;
    this.steering = true;
    // of what it showed it keeps the middle, unless there is somewhere to go
    let camera = resized ? this.camera(map) : null;
    const growing = resized && was ? this.grow(map) : null;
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
      camera = this.toRoute(now.route);
    } else if (
      this.view === 'start' &&
      (restarted || resized || rechosen || now.places !== was?.places)
    ) {
      camera = this.toStart(map);
    } else if (this.view === 'place' && now.chosen && (resized || rechosen || rerouted)) {
      camera = this.toPlace(map, now.chosen);
    }
    if (now.chosen && !now.route && (resized || byTap)) {
      const from = camera ?? this.camera(map);
      const seen = this.revealing(from, now.chosen);
      camera = seen === from ? camera : seen;
    }
    if (camera) {
      this.go(map, camera, resized ? (growing?.duration ?? null) : MOVE_MS);
    }
    if (resized && !growing) {
      map.redraw(); // a new size has wiped it
    }
    this.steering = false;
    this.settle(map);
  }

  /**
   * Moves the left edge to where the place of the map now begins. Drawn is at once all
   * that is seen on the way, so that the canvas gets another size only once.
   *
   * @returns how long it takes; `null`: it is there
   */
  private grow(map: MapLibreMap): { duration: number } | null {
    const frame = this.window().nativeElement;
    const seen = this.size.width - (parseFloat(getComputedStyle(frame).marginLeft) || 0);
    this.growth?.cancel();
    this.growth = null;
    this.size = this.sizeNow();
    const { width } = this.size;
    const timing = seen === width || !frame.animate ? null : easeMove(frame);
    this.draw(map, timing ? Math.max(width, this.staged.width) : width);
    if (!timing) {
      this.widen(null, null);
    } else {
      map.redraw();
      const edge = [{ marginLeft: `${width - seen}px` }, { marginLeft: '0px' }];
      this.growth = frame.animate(edge, timing);
      this.growth.onfinish = () => {
        this.growth = null;
        this.fit(map);
      };
    }
    return timing;
  }

  /** What is drawn beyond the left edge of the map's place, in pixels. */
  private aside(): number {
    return this.staged.width - this.size.width;
  }

  /** So wide from the right edge, where what is seen stays. */
  private draw(map: MapLibreMap, width: number): void {
    const { width: before, height } = this.staged;
    const centre = map.unproject([before - width / 2, height / 2]);
    this.staged = { width, height: this.size.height };
    this.widen(width, this.size.width);
    if (width !== before || height !== this.size.height) {
      map.resize();
      map.jumpTo({ center: centre });
    }
  }

  /** Draws no more than the map's place, once nothing moves any more. */
  private fit(map: MapLibreMap): void {
    if (this.destroyed || this.steering || this.growth || map.isMoving()) {
      return;
    }
    if (this.aside() !== 0 || this.staged.height !== this.size.height) {
      this.steering = true;
      this.draw(map, this.size.width);
      map.redraw();
      this.steering = false;
    }
    this.widen(null, null);
    this.settle(map);
  }

  /** In pixels; `null`: as wide as what is seen. */
  private widen(stage: number | null, controls: number | null): void {
    const css = (width: number | null) => (width === null ? '' : `${width}px`);
    this.stage().nativeElement.style.width = css(stage);
    this.controls().nativeElement.style.width = css(controls);
  }

  /** The place of the map has another size, not by the guest. */
  private adapt(map: MapLibreMap): void {
    const { width, height } = this.sizeNow();
    if (width === this.size.width && height === this.size.height) {
      return;
    }
    const still = !this.growth && this.aside() === 0;
    this.size = { width, height };
    if (still) {
      this.staged = this.size;
      map.resize();
      map.redraw();
    }
  }

  /** Where the map is going, or is. */
  private camera(map: MapLibreMap): Camera {
    if (this.aim) {
      return this.aim;
    }
    const { lat, lng } = map.getCenter();
    return this.shifted({ lat, lon: lng, zoom: map.getZoom() }, this.aside() / 2, 0);
  }

  /** To the right and down, in pixels. */
  private shifted(camera: Camera, right: number, down: number): Camera {
    if (right === 0 && down === 0) {
      return camera;
    }
    const { zoom } = camera;
    const { x, y } = onMap(camera, zoom, 1);
    return { ...fromMap({ x: x + right, y: y + down }, zoom, 1), zoom };
  }

  private padding(): { top: number; right: number; bottom: number; left: number } {
    const rem = this.rem();
    const { top, right, bottom, left } = this.enlarged() ? FREE_ENLARGED : FREE_SMALL;
    return { top: top * rem, right: right * rem, bottom: bottom * rem, left: left * rem };
  }

  private around(map: MapLibreMap, places: readonly Position[], maxZoom: number): Camera | null {
    const padding = this.padding();
    padding.left += this.aside();
    const lats = places.map(({ lat }) => lat);
    const lons = places.map(({ lon }) => lon);
    const camera = map.cameraForBounds(
      [
        [Math.min(...lons), Math.min(...lats)],
        [Math.max(...lons), Math.max(...lats)],
      ],
      { padding, maxZoom },
    );
    if (!camera?.center || camera.zoom === undefined) {
      return null;
    }
    const { lat, lng } = camera.center as { lat: number; lng: number };
    return this.shifted({ lat, lon: lng, zoom: camera.zoom }, this.aside() / 2, 0);
  }

  /** The property and the places nearest to it, or those it was opened for. */
  private toStart(map: MapLibreMap): Camera | null {
    const home = this.home();
    const start = this.start();
    const wanted = this.places().filter(({ id }) => start.stops.includes(id));
    const places = wanted.length && start !== this.leftStart ? wanted : nearest(this.places());
    return this.around(map, [home, ...places], places.length ? FIRST_ZOOM : ALONE_ZOOM);
  }

  /** All of it, with room for the pins and their names. */
  private toRoute(route: Route, withHome = comesNear(route, this.home())): Camera {
    const chosen = this.chosen()!;
    const rem = this.rem();
    const { width, height } = this.room();
    const { top, right, bottom, left } = this.enlarged() ? FREE_ROUTE_ENLARGED : FREE_ROUTE;
    const stand = this.chosenPin()?.stand ?? null;
    const { zoom, whole } = fitting(
      (zoom) =>
        this.arrangeWay(route, chosen, zoom, stand && keptAcross(stand)).whole[
          withHome ? 'withHome' : 'alone'
        ],
      { width: width - left - right, height: height - top - bottom },
      FIRST_ZOOM,
    );
    const middle = {
      x: (whole.left + whole.right + right - left) / 2,
      y: (whole.top + whole.bottom + bottom - top) / 2,
    };
    const { lat, lon } = fromMap(middle, zoom, rem);
    // no cluster is in its way: the pins can stand from the start as they will there
    this.rest.update(({ round }) => ({
      zoom,
      centre: { lat, lon },
      crowd: [],
      of: '',
      round: round + 1,
    }));
    return { lat, lon, zoom };
  }

  /** The place, with the property as long as that tells something. */
  private toPlace(map: MapLibreMap, place: GuestPlace): Camera {
    const km = kilometres(this.home(), place);
    const both = this.around(map, [this.home(), place], PLACE_ZOOM);
    const far = km > OVERVIEW_KM;
    if (both && both.zoom > (far ? WIDEST_ZOOM : ALONE_ZOOM)) {
      return both;
    }
    const zoom = far ? WIDEST_ZOOM + 2 : Math.min(ALONE_ZOOM + 1, closestZoom(km) - 1);
    return { lat: place.lat, lon: place.lon, zoom };
  }

  /** @param duration `null`: at once */
  private go(map: MapLibreMap, camera: Camera | null, duration: number | null): void {
    if (!camera) {
      return;
    }
    const { lat, lon, zoom } = this.shifted(camera, -this.aside() / 2, 0);
    const center = { lat, lng: lon };
    const { width, height } = this.staged;
    const { x, y } = map.project(center);
    // from far away the map on the way there would only cost time
    if (duration !== null && Math.hypot(x - width / 2, y - height / 2) < 2 * (width + height)) {
      map.easeTo({ center, zoom, duration });
      this.aim = map.isMoving() ? camera : null;
    } else {
      map.jumpTo({ center, zoom });
    }
  }

  /** Moves the map no more than it takes to see the pin, or its info card. */
  private revealing(camera: Camera, place: Position): Camera {
    const rem = this.rem();
    const { width, height } = this.size;
    const [middle, at] = [camera, place].map((one) => onMap(one, camera.zoom, 1)) as [
      Offset,
      Offset,
    ];
    const [x, y] = [at.x - middle.x + width / 2, at.y - middle.y + height / 2];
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
      const { turn, arm, name } = this.chosenPin()!.stand;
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
    return this.shifted(camera, ...move);
  }
}

function imageName(icon: string, benefit: boolean): string {
  return benefit ? `${icon} benefit` : icon;
}

const idsOf = (places: readonly GuestPlace[]) => places.map(({ id }) => id).join(' ');

function crowdOf(map: MapLibreMap): Rest['crowd'] {
  // one at the edge of a tile is in both of them
  const seen = new Set<unknown>();
  return map.querySourceFeatures(PLACES).flatMap(({ geometry, properties }): Rest['crowd'] => {
    const [lon, lat] = coordinates(geometry);
    const { cluster_id: cluster, point_count: count, id } = properties;
    if (seen.has(cluster ?? id)) {
      return [];
    }
    seen.add(cluster ?? id);
    return cluster === undefined
      ? [{ lat, lon, place: String(id) }]
      : [{ lat, lon, cluster: Number(cluster), count: Number(count) }];
  });
}

const UPRIGHT: Stand = { turn: 0, arm: 0, name: null };

/** Upright on its spot. */
function pinOf(place: GuestPlace): Pin {
  return {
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
    stand: UPRIGHT,
    x: 0,
    y: 0,
  };
}

/** Of a point. */
function coordinates(geometry: MapGeoJSONFeature['geometry']): [number, number] {
  return (geometry as unknown as { coordinates: [number, number] }).coordinates;
}
