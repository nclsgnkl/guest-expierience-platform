import {
  Component,
  DestroyRef,
  ViewContainerRef,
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
import { momentIn } from './opening-hours';
import {
  CATEGORIES,
  choose,
  filtersOf,
  guestPlaces,
  matches,
  startOf,
  type Filter,
} from './places';
import type { Surroundings, UmgebungScreen } from './umgebung.definition';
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

const FILTER_ICONS = { all: 'phosphorSquaresFour', recommendations: 'phosphorHeart' } as const;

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

  private readonly places = computed(
    () => guestPlaces(this.surroundings()?.places ?? [], this.content().extras, this.today()),
    SAME_CONTENT,
  );

  protected readonly view = computed<'ready' | 'loading' | 'unavailable'>(() => {
    if (this.places().length > 0) {
      return 'ready';
    }
    const { data, receivedAt, failed } = this.live();
    const waiting = data === null ? receivedAt === null : this.surroundings()?.loading === true;
    return waiting && !failed ? 'loading' : 'unavailable';
  });

  /**
   * Empty: the start applies. An object, so that every choice, also of the same
   * filter, starts a list of its own.
   */
  protected readonly chosen = signal<{ readonly filters: readonly Filter[] }>({ filters: [] });
  private readonly available = computed(
    () => filtersOf(this.places(), this.content().categories),
    SAME_CONTENT,
  );
  /**
   * Those that apply. They never change under the guest's hands: one only goes once it
   * has no places any more, and with the last of them the start applies again. Empty
   * before the first places.
   */
  private readonly inUse = linkedSignal<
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
      return left.length > 0 ? left : [startOf(available)];
    },
    ...SAME_CONTENT,
  });
  protected readonly filters = computed(() =>
    this.available().map((key) => ({
      key,
      label: this.texts()[key],
      icon: key === 'all' || key === 'recommendations' ? FILTER_ICONS[key] : CATEGORIES[key].icon,
      chosen: this.inUse().includes(key),
    })),
  );
  protected readonly shown = computed(() => {
    const filters = this.inUse();
    return this.places().filter((place) => filters.some((filter) => matches(place, filter)));
  });

  private readonly openId = signal<string | null>(null);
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
  /** The map data's; the manager's own places need no source. */
  protected readonly source = computed(() => {
    const { source, mapLicence, mapLicenceAsOf } = this.texts();
    return this.map() === null ? this.dated(source) : (this.dated(mapLicenceAsOf) ?? mapLicence);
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
  }

  protected choose(filter: Filter): void {
    this.chosen.set({ filters: choose(this.inUse(), filter) });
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
