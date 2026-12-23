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
  viewChild,
  type ElementRef,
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
  type Target,
} from './departures';
import { reached } from './from-time';
import { TransitFilterComponent } from './transit-filter.component';
import type { Board, TransitScreen } from './transit.definition';

/** How often countdowns move on between two answers. */
const TICK_MS = 10_000;

/**
 * The `transit` module's screen (`docs/design/screens-inhouse/transit.md`): the
 * next departures, filters by direction and start time, and the way of the
 * chosen trip. The server narrows: it only sends the next departures.
 */
@Component({
  selector: 'app-transit-module',
  imports: [LoadingSpinnerComponent, NgIcon, TransitFilterComponent],
  templateUrl: './transit-module.component.html',
  styleUrl: './transit-module.component.css',
})
export class TransitModuleComponent {
  readonly content = input.required<TransitScreen>();
  readonly live = input<LiveState>(LIVE_WAITING);
  readonly narrow = input<LiveNarrow>(() => undefined);

  private readonly calls = viewChild<ElementRef<HTMLElement>>('calls');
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

  protected readonly targets = computed(() => targets(this.board()?.destinations ?? []));

  /** The chosen direction; `null` is all, where it drops when the station is gone. */
  protected readonly picked = linkedSignal<readonly Target[], Target | null>({
    source: this.targets,
    computation: (offered, previous) => {
      const chosen = previous?.value ?? null;
      if (chosen === null || offered.length === 0) {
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
      const from = this.from();
      const to = this.picked()?.station;
      return { ...(from !== null && { from }), ...(to !== undefined && { to }) };
    },
    { equal: sameQuery },
  );

  protected readonly narrowed = computed(() => !sameQuery(this.query()));

  protected readonly state = computed<'ready' | 'loading' | 'unavailable'>(() => {
    const { receivedAt, failed, query } = this.live();
    // what is held answers another choice
    if (!sameQuery(query, this.query())) {
      return failed ? 'unavailable' : 'loading';
    }
    const asOf = this.board()?.asOf;
    if (asOf !== undefined && asOf !== null && this.now() - asOf <= MAX_AGE_MS) {
      // old data with nothing left to catch says nothing about what is still coming
      const nothing = this.departures().every((departure) => hasLeft(departure, this.now()));
      return nothing && this.outdated(asOf) ? 'unavailable' : 'ready';
    }
    return receivedAt === null && !failed ? 'loading' : 'unavailable';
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
    return this.departures().map((departure) =>
      toRow(departure, this.now(), this.format(), texts, sought, stale),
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
      line: trip.line,
      destination: trip.destination,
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
    this.toTop(this.calls());
  }

  private toTop(element: ElementRef<HTMLElement> | undefined): void {
    if (element) {
      element.nativeElement.scrollTop = 0;
    }
  }
}
