import {
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
  type ElementRef,
} from '@angular/core';
import { NgIcon } from '@ng-icons/core';

import { LIVE_WAITING, type LiveState } from '../../core/modules/module-api';
import {
  MAX_AGE_MS,
  STALE_AFTER_MS,
  clockTime,
  destinations,
  findAgain,
  hasLeft,
  stopTime,
  toRow,
  towards,
  upcoming,
  type Target,
} from './departures';
import type { Board, TransitScreen } from './transit.definition';

/** How often countdowns move on between two answers. */
const TICK_MS = 10_000;

/**
 * The `transit` module's screen (`docs/design/screens-inhouse/transit.md`): the
 * next departures, a filter by destination and the way of the chosen trip.
 */
@Component({
  selector: 'app-transit-module',
  imports: [NgIcon],
  templateUrl: './transit-module.component.html',
  styleUrl: './transit-module.component.css',
})
export class TransitModuleComponent {
  readonly content = input.required<TransitScreen>();
  readonly live = input<LiveState>(LIVE_WAITING);

  private readonly list = viewChild<ElementRef<HTMLElement>>('list');
  private readonly calls = viewChild<ElementRef<HTMLElement>>('calls');
  private readonly tick = signal(0);

  /** `TRANSIT_LIVE` parsed it. */
  private readonly board = computed(() => this.live().data as Board | null);

  /** The server's time, carried forward by this device's clock. */
  private readonly now = computed(() => {
    this.tick();
    const board = this.board();
    const receivedAt = this.live().receivedAt;
    return board && receivedAt !== null ? Date.now() + board.serverTime - receivedAt : Date.now();
  });

  protected readonly state = computed<'ready' | 'loading' | 'unavailable'>(() => {
    const asOf = this.board()?.asOf;
    if (asOf !== undefined && asOf !== null && this.now() - asOf <= MAX_AGE_MS) {
      // old data with nothing left to catch says nothing about what is still coming
      const nothing = this.departures().every((departure) => hasLeft(departure, this.now()));
      return nothing && this.outdated(asOf) ? 'unavailable' : 'ready';
    }
    const { receivedAt, failed } = this.live();
    return receivedAt === null && !failed ? 'loading' : 'unavailable';
  });

  private readonly format = computed(() =>
    stopTime(this.content().texts.locale, this.board()?.timeZone ?? null),
  );

  /** The line that warns of old data, or `null`. */
  protected readonly stale = computed(() => {
    const asOf = this.board()?.asOf;
    if (this.state() !== 'ready' || asOf === undefined || asOf === null) {
      return null;
    }
    return this.outdated(asOf)
      ? this.content().texts.stale.replace('{time}', this.format().clock(asOf))
      : null;
  });

  private readonly departures = computed(() =>
    upcoming(this.board()?.departures ?? [], this.now()),
  );

  protected readonly targets = computed(() => destinations(this.departures()));

  /** The chosen station's key; `null` is "all", where it drops when the station is gone. */
  protected readonly picked = linkedSignal<readonly Target[], string | null>({
    source: this.targets,
    computation: (targets, previous) => {
      const chosen = previous?.source.find((target) => target.station === previous.value);
      return chosen ? findAgain(targets, chosen) : null;
    },
  });

  private readonly shown = computed(() => {
    const picked = this.picked();
    return picked === null ? this.departures() : towards(this.departures(), picked);
  });

  protected readonly rows = computed(() => {
    const texts = this.content().texts;
    const stale = this.stale() !== null;
    return this.shown().map((departure) =>
      toRow(departure, this.now(), this.format(), texts, this.picked(), stale),
    );
  });

  private readonly tapped = signal<string | null>(null);

  private readonly selected = computed(() => {
    const shown = this.shown();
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
    if (!trip || !this.shown().some((departure) => departure.stops.length > 0)) {
      return null;
    }
    const sought = this.picked();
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

  constructor() {
    const timer = setInterval(() => this.tick.update((ticks) => ticks + 1), TICK_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  private outdated(asOf: number): boolean {
    return this.live().failed || this.now() - asOf > STALE_AFTER_MS;
  }

  protected pick(station: string | null): void {
    this.picked.set(station);
    this.tapped.set(null);
    this.toTop(this.list());
    this.toTop(this.calls());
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
