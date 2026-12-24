import { CdkTrapFocus } from '@angular/cdk/a11y';
import { CdkConnectedOverlay, CdkOverlayOrigin } from '@angular/cdk/overlay';
import { Component, computed, effect, input, output, signal } from '@angular/core';
import { NgIcon } from '@ng-icons/core';

import type { StopLines, TransitStop } from './transit.definition';
import type { TransitTexts } from './transit.texts';

/**
 * The heading over the departures: the stop, and with two or more stored ones
 * the choice of which to show. At least one stays chosen.
 */
@Component({
  selector: 'app-transit-stops',
  imports: [CdkConnectedOverlay, CdkOverlayOrigin, CdkTrapFocus, NgIcon],
  templateUrl: './transit-stops.component.html',
  styleUrl: './transit-stops.component.css',
})
export class TransitStopsComponent {
  readonly texts = input.required<TransitTexts>();
  /** At least one, the default first. */
  readonly stops = input.required<readonly TransitStop[]>();
  readonly lines = input.required<readonly StopLines[]>();
  /** Keys of the stops that say so in place of their lines. */
  readonly withoutData = input<readonly string[]>([]);
  /** Keys of the chosen stops, at least one. */
  readonly selected = input.required<readonly string[]>();
  /** Without the box: what is chosen stays, except for the first stop unless `firstLocked`. */
  readonly locked = input(false);
  readonly firstLocked = input(false);
  readonly selectedChange = output<readonly string[]>();

  protected readonly open = signal(false);
  /** Counts the taps that would have left no stop chosen. */
  protected readonly nudged = signal(0);

  protected readonly all = computed(() =>
    this.stops().every((stop) => this.selected().includes(stop.key)),
  );

  protected readonly label = computed(() =>
    this.all() && this.stops().length > 1
      ? this.texts().allStops
      : this.stops()
          .filter((stop) => this.selected().includes(stop.key))
          .map((stop) => stop.name)
          .join(', '),
  );

  protected readonly linesByStop = computed(
    () => new Map(this.lines().map(({ key, lines }) => [key, lines])),
  );

  private readonly first = computed(() => this.stops()[0]!.key);

  /** Nothing in the list would work. */
  protected readonly switchLocked = computed(
    () => this.locked() && (this.firstLocked() || this.same([this.first()])),
  );

  constructor() {
    // the list goes with the switch and must not come back open
    effect(() => {
      if (this.stops().length === 1) {
        this.open.set(false);
      }
    });
  }

  protected show(): void {
    this.nudged.set(0);
    this.open.update((open) => !open);
  }

  protected close(): void {
    this.open.set(false);
  }

  protected only(key: string): void {
    this.selectedChange.emit([key]);
    this.close();
  }

  private same(keys: readonly string[]): boolean {
    const chosen = this.selected();
    return keys.length === chosen.length && keys.every((key) => chosen.includes(key));
  }

  /** Whether choosing `keys` would need the box; none are the ones that stay. */
  protected blocked(keys: readonly string[]): boolean {
    const toFirst = keys.length === 1 && keys[0] === this.first();
    return this.locked() && keys.length > 0 && !this.same(keys) && (this.firstLocked() || !toFirst);
  }

  /** What is chosen once `key` is added or taken away. */
  protected toggled(key: string): readonly string[] {
    const chosen = this.selected();
    return this.stops()
      .map((stop) => stop.key)
      .filter((other) => (other === key) !== chosen.includes(other));
  }

  /** All of them; with all chosen already, back to the default. */
  protected readonly toggledAll = computed(() =>
    this.all() ? [this.first()] : this.stops().map((stop) => stop.key),
  );

  protected toggle(key: string): void {
    const next = this.toggled(key);
    if (next.length === 0) {
      this.nudged.update((taps) => taps + 1);
    } else {
      this.choose(next);
    }
  }

  protected toggleAll(): void {
    this.choose(this.toggledAll());
  }

  private choose(keys: readonly string[]): void {
    this.nudged.set(0);
    this.selectedChange.emit(keys);
  }

  protected escape(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.close();
    }
  }
}
