import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { NgIcon } from '@ng-icons/core';

import { LoadingSpinnerComponent, spinning } from '../../core/modules/loading-spinner.component';
import {
  LIVE_WAITING,
  sameQuery,
  type LiveNarrow,
  type LiveQuery,
  type LiveState,
} from '../../core/modules/module-api';
import {
  MAX_AGE_MS,
  STALE_AFTER_MS,
  clockTime,
  findAgain,
  hasLeft,
  stopTime,
  targets,
  toRow,
  upcoming,
  vehicle,
  type Target,
} from './departures';
import { reached } from './from-time';
import { TransitFilterComponent } from './transit-filter.component';
import { TransitRouteComponent } from './transit-route.component';
import { TransitStopsComponent } from './transit-stops.component';
import type { Board, StopLines, TransitScreen, TransitStop } from './transit.definition';

/** How often countdowns move on between two answers. */
const TICK_MS = 10_000;

/** The wanted keys that are still stored, in list order; `null` for the default. */
function choiceOf(
  stops: readonly TransitStop[],
  wanted: readonly string[] | null,
): readonly string[] | null {
  const kept = stops.map((stop) => stop.key).filter((key) => wanted?.includes(key));
  return kept.length === 0 || (kept.length === 1 && kept[0] === stops[0]!.key) ? null : kept;
}

/**
 * The `transit` module's screen (`docs/design/screens-inhouse/transit.md`): the
 * next departures of the chosen stops, filters by direction and start time, and
 * the way of the chosen trip. The server narrows: it only sends the next
 * departures.
 */
@Component({
  selector: 'app-transit-module',
  imports: [
    LoadingSpinnerComponent,
    NgIcon,
    TransitFilterComponent,
    TransitRouteComponent,
    TransitStopsComponent,
  ],
  templateUrl: './transit-module.component.html',
  styleUrl: './transit-module.component.css',
})
export class TransitModuleComponent {
  readonly content = input.required<TransitScreen>();
  readonly live = input<LiveState>(LIVE_WAITING);
  readonly narrow = input<LiveNarrow>(() => undefined);

  private readonly tick = signal(0);

  /** `TRANSIT_LIVE` parsed it. */
  private readonly board = computed(() => this.live().data as Board | null);

  /** The server's time, carried forward by this device's clock. */
  protected readonly now = computed(() => {
    this.tick();
    const board = this.board();
    const receivedAt = this.live().receivedAt;
    return board && receivedAt !== null ? Date.now() + board.serverTime - receivedAt : Date.now();
  });

  /** Kept while an answer says nothing, so that the filters stay usable. */
  protected readonly timeZone = linkedSignal<string | null, string | null>({
    source: () => this.board()?.timeZone ?? null,
    computation: (zone, previous) => zone ?? previous?.value ?? null,
  });

  /** The guest's stops; `null` is the default, the first stored one. */
  private readonly choice = linkedSignal<readonly TransitStop[], readonly string[] | null>({
    source: () => this.content().stops,
    computation: (stops, previous) => choiceOf(stops, previous?.value ?? null),
  });

  protected readonly selectedStops = computed(
    () => this.choice() ?? [this.content().stops[0]!.key],
  );

  /** The lines of the stops, kept while an answer has none. */
  protected readonly lines = linkedSignal<readonly StopLines[], readonly StopLines[]>({
    source: () => this.board()?.stops ?? [],
    computation: (stops, previous) =>
      stops.some((stop) => stop.lines.length > 0) ? stops : (previous?.value ?? []),
  });

  protected readonly targets = computed(() => targets(this.board()?.destinations ?? []));

  /** The chosen direction; `null` is all, where it drops when the station is gone. */
  protected readonly picked = linkedSignal<
    { offered: readonly Target[]; answered: boolean },
    Target | null
  >({
    // an answer without `asOf` says nothing about the stations
    source: () => ({
      offered: this.targets(),
      answered: (this.board()?.asOf ?? null) !== null,
    }),
    computation: ({ offered, answered }, previous) => {
      const chosen = previous?.value ?? null;
      if (chosen === null || !answered) {
        return chosen;
      }
      const station = findAgain(offered, chosen);
      return offered.find((target) => target.station === station) ?? null;
    },
  });

  /** The chosen start time; `null` is now, where it returns once reached. */
  protected readonly from = linkedSignal<number, string | null>({
    source: this.now,
    computation: (now, previous) => {
      const from = previous?.value ?? null;
      const zone = untracked(this.timeZone);
      return from !== null && zone !== null && !reached(from, now, zone) ? from : null;
    },
  });

  private readonly query = computed<LiveQuery>(
    () => {
      const stops = this.choice();
      const from = this.from();
      const to = this.picked()?.station;
      return {
        ...(stops !== null && { stops: stops.join(',') }),
        ...(from !== null && { from }),
        ...(to !== undefined && { to }),
      };
    },
    { equal: sameQuery },
  );

  /** Whether a filter is set; the choice of stops is none. */
  protected readonly filtered = computed(() => this.from() !== null || this.picked() !== null);

  protected readonly state = computed<'ready' | 'loading' | 'unavailable'>(() => {
    const { receivedAt, failed, pending, query } = this.live();
    // what is held answers another choice, or the default changed and the content still lags
    const another = this.board()?.departures.some(
      (departure) => !this.selectedStops().includes(departure.stop),
    );
    if (another || !sameQuery(query, this.query())) {
      return failed ? 'unavailable' : 'loading';
    }
    const asOf = this.board()?.asOf;
    if (asOf !== undefined && asOf !== null && this.now() - asOf <= MAX_AGE_MS) {
      // old data with nothing left to catch says nothing about what is still coming
      const nothing = this.departures().every((departure) => hasLeft(departure, this.now()));
      return nothing && this.outdated(asOf) ? 'unavailable' : 'ready';
    }
    return pending || (receivedAt === null && !failed) ? 'loading' : 'unavailable';
  });

  private readonly waiting = spinning(() => this.state() === 'loading');

  /** What the screen shows: an answer waits for a spinner that has to stay. */
  protected readonly view = computed(() => (this.waiting() ? 'loading' : this.state()));

  private readonly format = computed(() =>
    stopTime(this.content().texts.locale, this.board()?.timeZone ?? null),
  );

  /** The line that warns of old data, or `null`. */
  protected readonly stale = computed(() => {
    const asOf = this.board()?.asOf;
    if (this.view() !== 'ready' || asOf === undefined || asOf === null) {
      return null;
    }
    return this.outdated(asOf)
      ? this.content().texts.stale.replace('{time}', this.format().clock(asOf))
      : null;
  });

  private readonly departures = computed(() =>
    upcoming(this.board()?.departures ?? [], this.now()),
  );

  protected readonly rows = computed(() => {
    const texts = this.content().texts;
    const stale = this.stale() !== null;
    const sought = this.picked()?.station ?? null;
    // with several stops chosen, each row says where it leaves
    const several = this.selectedStops().length > 1;
    return this.departures().map((departure) =>
      toRow(
        departure,
        this.now(),
        this.format(),
        texts,
        sought,
        stale,
        several ? this.stopName(departure.stop) : null,
      ),
    );
  });

  private readonly tapped = signal<string | null>(null);

  private readonly selected = computed(() => {
    const shown = this.departures();
    const toCatch = shown.filter((departure) => !hasLeft(departure, this.now()));
    return (
      shown.find((departure) => departure.id === this.tapped()) ??
      toCatch.find((departure) => !departure.cancelled) ??
      toCatch[0] ??
      null
    );
  });

  protected readonly selectedId = computed(() => this.selected()?.id ?? null);

  /** `null` when no listed trip has a known way: the list then stands alone. */
  protected readonly route = computed(() => {
    const trip = this.selected();
    if (!trip || !this.departures().some((departure) => departure.stops.length > 0)) {
      return null;
    }
    const sought = this.picked()?.station;
    const format = this.format();
    return {
      id: trip.id,
      line: trip.line,
      destination: trip.destination,
      ...vehicle(trip, this.content().texts),
      stop: this.stopName(trip.stop),
      departs: trip.cancelled ? null : clockTime(trip.scheduled, trip.expected, format),
      calls: trip.stops.map((stop) => ({
        name: stop.name,
        ...clockTime(stop.scheduled, stop.time, format),
        sought: stop.station === sought,
      })),
    };
  });

  /** Whether the last listed answer had a way, for the panels while loading. */
  private readonly hadRoute = linkedSignal<boolean | null, boolean>({
    source: () =>
      this.view() === 'ready' && this.rows().length > 0 ? this.route() !== null : null,
    computation: (has, previous) => has ?? previous?.value ?? true,
  });

  protected readonly routePanel = computed(() => {
    // read in every state, so that it is remembered
    const before = this.hadRoute();
    return this.view() === 'loading' ? before : this.view() === 'ready' && this.route() !== null;
  });

  constructor() {
    const timer = setInterval(() => this.tick.update((ticks) => ticks + 1), TICK_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
    effect(() => this.narrow()(this.query()));
  }

  private outdated(asOf: number): boolean {
    return this.live().failed || this.now() - asOf > STALE_AFTER_MS;
  }

  private stopName(key: string): string | null {
    return this.content().stops.find((stop) => stop.key === key)?.name ?? null;
  }

  protected chooseStops(keys: readonly string[]): void {
    this.choice.set(choiceOf(this.content().stops, keys));
    this.tapped.set(null);
  }

  protected pick(target: Target | null): void {
    this.picked.set(target);
    this.tapped.set(null);
  }

  protected startAt(from: string | null): void {
    this.from.set(from);
    this.tapped.set(null);
  }

  protected select(id: string): void {
    this.tapped.set(id);
  }
}
