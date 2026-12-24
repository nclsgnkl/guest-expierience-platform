import {
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';

import { LoadingSpinnerComponent, spinning } from '../../core/modules/loading-spinner.component';
import { LIVE_WAITING, type LiveState } from '../../core/modules/module-api';
import { GONE_AFTER_MS, stopTime } from './departures';
import type { WidgetBoard } from './transit-widget';
import type { TransitScreen } from './transit.definition';

const TICK_MS = 10_000;

/**
 * The next departures of one stop, as planned
 * (`docs/design/screens-inhouse/module-system.md` -> Departures).
 */
@Component({
  selector: 'app-transit-widget',
  imports: [LoadingSpinnerComponent],
  templateUrl: './transit-widget.component.html',
  styleUrl: './transit-widget.component.css',
})
export class TransitWidgetComponent {
  readonly content = input.required<TransitScreen>();
  readonly live = input<LiveState>(LIVE_WAITING);

  private readonly tick = signal(0);

  /** `TRANSIT_WIDGET_LIVE` parsed it. */
  private readonly board = computed(() => this.live().data as WidgetBoard | null);

  /** The server's time, carried forward by this device's clock. */
  private readonly now = computed(() => {
    this.tick();
    const { receivedAt } = this.live();
    const board = this.board();
    return board && receivedAt !== null ? Date.now() + board.serverTime - receivedAt : Date.now();
  });

  /** While loading: the one just chosen, else the one before. */
  private readonly stopKey = linkedSignal<string | null, string | null>({
    source: () => this.board()?.stopKey ?? this.live().chosen?.['stop']?.[0] ?? null,
    computation: (key, previous) => key ?? previous?.value ?? null,
  });

  protected readonly stop = computed(() => {
    const { stops } = this.content();
    const stored = stops.find(({ key }) => key === this.stopKey()) ?? stops[0]!;
    return this.board()?.stop ?? stored.name;
  });

  protected readonly rows = computed(() => {
    const { locale, tomorrow } = this.content().texts;
    const format = stopTime(locale, this.board()?.timeZone ?? null);
    const now = this.now();
    return (this.board()?.departures ?? [])
      .filter(({ scheduled }) => scheduled >= now - GONE_AFTER_MS)
      .map(({ line, destination, scheduled }) => ({
        line,
        destination,
        time: format.clock(scheduled),
        day: format.day(scheduled, now, tomorrow),
      }));
  });

  private readonly state = computed<'ready' | 'none' | 'loading' | 'unavailable'>(() => {
    if (this.rows().length > 0) {
      return 'ready';
    }
    const { receivedAt, failed, offline, pending } = this.live();
    if (failed || offline) {
      return 'unavailable'; // what is kept says nothing about later departures
    }
    const departures = this.board()?.departures ?? null;
    if (departures !== null) {
      // the ones there were have left: the next answer brings more
      return departures.length === 0 ? 'none' : 'loading';
    }
    return pending || receivedAt === null ? 'loading' : 'unavailable';
  });

  private readonly waiting = spinning(() => this.state() === 'loading');

  protected readonly view = computed(() => (this.waiting() ? 'loading' : this.state()));

  /** What is shown came after waiting here for it: it fades in. */
  protected readonly reloaded = linkedSignal<string, boolean>({
    source: this.view,
    computation: (_, previous) => previous?.source === 'loading',
  });

  constructor() {
    const timer = setInterval(() => this.tick.update((ticks) => ticks + 1), TICK_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }
}
