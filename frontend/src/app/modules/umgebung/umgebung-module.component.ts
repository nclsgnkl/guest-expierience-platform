import {
  Component,
  DestroyRef,
  ElementRef,
  ViewContainerRef,
  afterRenderEffect,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { NgIcon } from '@ng-icons/core';

import { LoadingSpinnerComponent } from '../../core/modules/loading-spinner.component';
import { LIVE_WAITING, type LiveNarrow, type LiveState } from '../../core/modules/module-api';
import { easeOut } from '../../core/modules/motion';
import { momentIn } from './opening-hours';
import { CATEGORIES, choose, filtersOf, guestPlaces, matches, type Filter } from './places';
import type { Arrival, Surroundings, UmgebungScreen } from './umgebung.definition';
import { UmgebungListComponent } from './umgebung-list.component';
import { UmgebungPlaceComponent } from './umgebung-place.component';
import { fill } from './umgebung.texts';

const TICK_MS = 10_000;

/** The box is asked again every 30 s: the same answer must not touch the list. */
const SAME_CONTENT = {
  equal: (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other),
};

/** MapLibre needs WebGL2. Asked before the library is loaded, which does not even load without. */
function canDrawMap(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  gl?.getExtension('WEBGL_lose_context')?.loseContext(); // a browser has only few of them
  return gl !== null;
}

const FILTER_ICONS = {
  all: 'phosphorSquaresFour',
  recommendations: 'phosphorHeart',
  stops: 'phosphorBus',
} as const;

/** A stored answer older than this may lack a stop that is there by now. */
const CURRENT_MS = 10_000;

/** What the guest looks at. An object, so that every choice, also of the same filter, is a new one. */
interface Choice {
  /** Empty: the start applies. */
  readonly filters: readonly Filter[];
  /** The ids of several stops the map shows at first, however far they are. */
  readonly stops: readonly string[];
}

const AS_USUAL = { filters: [], stops: [], open: null };

/**
 * The places around the property (`docs/design/screens-inhouse/surroundings.md`):
 * filters, the list and, in its place, the one the guest opened, and the map. Leaving
 * the section destroys this component and with it every choice.
 */
@Component({
  selector: 'app-umgebung-module',
  imports: [LoadingSpinnerComponent, NgIcon, UmgebungListComponent, UmgebungPlaceComponent],
  templateUrl: './umgebung-module.component.html',
  styleUrl: './umgebung-module.component.css',
})
export class UmgebungModuleComponent {
  readonly content = input.required<UmgebungScreen>();
  readonly live = input<LiveState>(LIVE_WAITING);
  /** Not used: every place is in the basic view. */
  readonly narrow = input<LiveNarrow>(() => undefined);
  /** `parseParams` checked them, but the box may know none of the stops. */
  readonly params = input<Arrival | null>(null);

  protected readonly texts = computed(() => this.content().texts);

  /** `UMGEBUNG_LIVE` parsed it. What is known stays while changed content is waiting for its data. */
  private readonly surroundings = linkedSignal<LiveState, Surroundings | null>({
    source: this.live,
    computation: ({ data, receivedAt }, previous) =>
      (data as Surroundings | null) ?? (receivedAt === null ? (previous?.value ?? null) : null),
    ...SAME_CONTENT,
  });

  private readonly now = signal(Date.now());
  private readonly timeZone = computed(() => this.surroundings()?.timeZone ?? null);
  private readonly momentAt = computed(() => momentIn(this.timeZone()));
  protected readonly moment = computed(() => this.momentAt()(this.now()), SAME_CONTENT);
  private readonly today = computed(() => this.moment().date);

  /** The stops as well. */
  private readonly places = computed(() => {
    const { places = [], stops = [] } = this.surroundings() ?? {};
    return guestPlaces(places, this.content().extras, this.today(), stops);
  }, SAME_CONTENT);

  private readonly openedAt = Date.now();
  /** What the section opens with, settled once; `null` until the answer is current enough. */
  private readonly opening = linkedSignal<
    (Choice & { readonly open: string | null }) | null,
    (Choice & { readonly open: string | null }) | null
  >({
    source: () => {
      const params = this.params();
      if (params === null) {
        return AS_USUAL;
      }
      const { receivedAt, failed, offline } = this.live();
      const old = receivedAt === null || receivedAt < this.openedAt - CURRENT_MS;
      const stops = this.places()
        .filter(({ category, id }) => category === 'stops' && params.stops.includes(id))
        .map(({ id }) => id);
      if (old && !failed && !offline && params.stops.some((id) => !stops.includes(id))) {
        return null;
      }
      if (stops.length === 0) {
        return AS_USUAL;
      }
      const filters: Filter[] = params.filters.includes('stops') ? [...params.filters] : ['stops'];
      return stops.length === 1
        ? { filters, stops: [], open: stops[0]! }
        : { filters, stops, open: null };
    },
    computation: (opening, previous) => previous?.value ?? opening,
  });

  protected readonly view = computed<'ready' | 'loading' | 'unavailable'>(() => {
    if (this.places().length > 0) {
      return this.opening() === null ? 'loading' : 'ready';
    }
    const { data, receivedAt, failed } = this.live();
    const waiting = data === null ? receivedAt === null : this.surroundings()?.loading === true;
    return waiting && !failed ? 'loading' : 'unavailable';
  });

  /** Each starts a list of its own. */
  protected readonly chosen = linkedSignal<Choice>(() => this.opening() ?? AS_USUAL);
  private readonly available = computed(
    () => filtersOf(this.places(), this.content().categories),
    SAME_CONTENT,
  );
  /**
   * Those that apply. They never change under the guest's hands: one only goes once it
   * has no places any more, and with the last of them the start applies again. Empty
   * before the first places.
   */
  protected readonly inUse = linkedSignal<
    { chosen: { filters: readonly Filter[] }; available: readonly Filter[] | null },
    readonly Filter[]
  >({
    source: () => ({
      chosen: this.chosen(),
      available: this.places().length > 0 ? this.available() : null,
    }),
    computation: ({ chosen, available }, previous) => {
      const filters = previous?.source.chosen === chosen ? previous.value : chosen.filters;
      if (available === null) {
        return filters;
      }
      const left = filters.filter((filter) => available.includes(filter));
      return left.length > 0 ? left : available.slice(0, 1);
    },
    ...SAME_CONTENT,
  });
  protected readonly filters = computed(() =>
    this.available().map((key) => ({
      key,
      label: this.texts()[key],
      icon:
        key === 'all' || key === 'recommendations' || key === 'stops'
          ? FILTER_ICONS[key]
          : CATEGORIES[key].icon,
      chosen: this.inUse().includes(key),
    })),
  );
  private readonly bar = viewChild<ElementRef<HTMLElement>>('bar');

  protected readonly shown = computed(() => {
    const filters = this.inUse();
    return this.places().filter((place) => filters.some((filter) => matches(place, filter)));
  });

  private readonly openId = linkedSignal<string | null>(() => this.opening()?.open ?? null);
  /** None or one: a list, so that each place gets a view of its own. */
  protected readonly open = computed(() => this.places().filter(({ id }) => id === this.openId()));

  private readonly drawing = computed(canDrawMap);
  private readonly mapFailed = signal(false);
  /** Its version while there is a map to show. */
  protected readonly map = computed(() => {
    const { mapVersion } = this.content();
    return mapVersion !== null && !this.mapFailed() && this.drawing() ? mapVersion : null;
  });
  private readonly mapOutlet = viewChild('mapOutlet', { read: ViewContainerRef });
  private readonly home = computed(() => this.content().position, SAME_CONTENT);
  /** The map fills the board; the normal view lies unchanged beneath it. */
  protected readonly enlarged = linkedSignal<string | null, boolean>({
    source: this.map,
    computation: (map, previous) => map !== null && (previous?.value ?? false),
  });

  /** More places are on their way. */
  protected readonly loadingMore = computed(() => {
    const { pending, offline } = this.live();
    return pending === true && offline !== true;
  });

  private readonly date = computed(() => {
    const { loadedAt = null } = this.surroundings() ?? {};
    return (
      loadedAt &&
      new Intl.DateTimeFormat(this.texts().locale, {
        dateStyle: 'long',
        timeZone: this.timeZone() ?? undefined,
      }).format(loadedAt)
    );
  });
  /** The map data's and the timetable's; the manager's own places need no source. */
  protected readonly source = computed(() => {
    const { source, mapLicence, mapLicenceAsOf, stopsSource } = this.texts();
    const ofMap =
      this.map() === null ? this.dated(source) : (this.dated(mapLicenceAsOf) ?? mapLicence);
    const ofStops = this.shown().some(({ category }) => category === 'stops') ? stopsSource : null;
    return [ofMap, ofStops].filter((text) => text !== null).join(' · ');
  });
  protected readonly hoursNote = computed(
    () => this.dated(this.texts().hoursAsOf) ?? this.texts().hoursNote,
  );

  constructor() {
    const timer = setInterval(() => this.now.set(Date.now()), TICK_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
    effect(() => {
      const outlet = this.mapOutlet();
      if (outlet) {
        void untracked(() => this.addMap(outlet));
      }
    });
    this.keepChosenInView();
  }

  /** Swipes the bar to a filter that has just been chosen. */
  private keepChosenInView(): void {
    let before: readonly Filter[] = [];
    afterRenderEffect(() => {
      const tiles = this.bar()?.nativeElement.children;
      const inUse = this.inUse();
      if (!tiles) {
        return;
      }
      const added = inUse.filter((filter) => !before.includes(filter)).at(-1);
      const opening = before.length === 0;
      before = inUse;
      const at = untracked(this.filters).findIndex(({ key }) => key === added);
      const tile = tiles[at];
      tile?.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
        behavior: opening || easeOut(tile) === null ? 'instant' : 'smooth',
      });
    });
  }

  protected choose(filter: Filter): void {
    this.chosen.set({ filters: choose(this.inUse(), filter), stops: [] });
    this.close();
  }

  protected show(id: string): void {
    this.openId.set(id);
  }

  protected close(): void {
    this.openId.set(null);
  }

  /**
   * Its code is loaded only now; without it there is no map. `@defer` would do the
   * same, but adds more to what every start of the app loads.
   */
  private async addMap(outlet: ViewContainerRef): Promise<void> {
    try {
      const { UmgebungMapComponent } = await import('./umgebung-map.component');
      if (outlet !== this.mapOutlet()) {
        return; // gone while loading
      }
      const map = outlet.createComponent(UmgebungMapComponent);
      const inputs = {
        version: this.map,
        home: this.home,
        places: this.shown,
        chosen: () => this.open()[0],
        enlarged: this.enlarged,
        start: this.chosen,
        answeredAt: () => this.live().receivedAt,
        texts: this.texts,
      };
      const handOver = () =>
        Object.entries(inputs).forEach(([name, value]) => map.setInput(name, value()));
      handOver();
      effect(handOver, { injector: map.injector });
      map.instance.opened.subscribe((id) => this.show(id));
      map.instance.closed.subscribe(() => this.close());
      map.instance.enlarge.subscribe((enlarged) => this.enlarged.set(enlarged));
      map.instance.failed.subscribe(() => this.mapFailed.set(true));
    } catch {
      this.mapFailed.set(true);
    }
  }

  private dated(text: string): string | null {
    const date = this.date();
    return date ? fill(text, { date }) : null;
  }
}
