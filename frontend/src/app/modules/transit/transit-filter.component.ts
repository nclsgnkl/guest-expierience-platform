import { CdkTrapFocus } from '@angular/cdk/a11y';
import { CdkConnectedOverlay, CdkOverlayOrigin } from '@angular/cdk/overlay';
import { Component, computed, input, model, signal } from '@angular/core';
import { NgIcon } from '@ng-icons/core';

import type { Target } from './departures';
import { EasedWidthDirective } from './eased-width.directive';
import { fromLabel } from './from-time';
import { TransitFromPickerComponent } from './transit-from-picker.component';
import type { TransitTexts } from './transit.texts';

/**
 * The two filters above the departures, direction and start time: a button
 * each, with its popover, and a way to remove what is chosen.
 */
@Component({
  selector: 'app-transit-filter',
  imports: [
    CdkConnectedOverlay,
    CdkOverlayOrigin,
    CdkTrapFocus,
    EasedWidthDirective,
    NgIcon,
    TransitFromPickerComponent,
  ],
  templateUrl: './transit-filter.component.html',
  styleUrl: './transit-filter.component.css',
})
export class TransitFilterComponent {
  readonly texts = input.required<TransitTexts>();
  readonly targets = input.required<readonly Target[]>();
  readonly picked = model<Target | null>(null);
  /** The chosen start time (`from-time.ts`); `null` is now. */
  readonly from = model<string | null>(null);
  readonly now = input.required<number>();
  readonly timeZone = input.required<string>();
  /** Without the box: nothing can be chosen, and removed only what does not stay. */
  readonly locked = input(false);
  readonly directionStays = input(false);
  readonly fromStays = input(false);

  protected readonly open = signal<'direction' | 'from' | null>(null);

  protected readonly fromText = computed(() => {
    const from = this.from();
    return from === null
      ? this.texts().fromNow
      : fromLabel(from, this.now(), this.timeZone(), this.texts());
  });

  protected toggle(which: 'direction' | 'from'): void {
    this.open.update((open) => (open === which ? null : which));
  }

  protected close(): void {
    this.open.set(null);
  }

  protected pick(target: Target | null): void {
    this.picked.set(target);
    this.close();
  }

  protected start(from: string | null): void {
    this.from.set(from);
    this.close();
  }

  protected escape(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.close();
    }
  }
}
