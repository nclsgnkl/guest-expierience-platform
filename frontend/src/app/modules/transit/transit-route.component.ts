import {
  Component,
  afterRenderEffect,
  computed,
  input,
  untracked,
  viewChild,
  type ElementRef,
} from '@angular/core';

import type { Change } from './departures';
import type { TransitTexts } from './transit.texts';

/** A time of day, with the timetable's when it no longer holds (`clockTime`). */
interface Time {
  readonly time: string;
  readonly planned: string | null;
  readonly change: Change;
}

/** The chosen trip, ready to print. */
export interface Way {
  readonly id: string;
  readonly line: string;
  readonly destination: string;
  readonly mode: string | null;
  /** Name of the stop it leaves from. */
  readonly stop: string | null;
  readonly platform: string | null;
  /** `null`: cancelled. */
  readonly departs: Time | null;
  /** `sought`: where the guest wants to go. */
  readonly calls: readonly (Time & { readonly name: string; readonly sought: boolean })[];
}

/** What the chosen trip is, where it leaves and where it goes on to. */
@Component({
  selector: 'app-transit-route',
  templateUrl: './transit-route.component.html',
  styleUrl: './transit-route.component.css',
})
export class TransitRouteComponent {
  readonly texts = input.required<TransitTexts>();
  readonly way = input.required<Way>();

  private readonly calls = viewChild<ElementRef<HTMLElement>>('calls');
  private readonly trip = computed(() => this.way().id);

  /** What stands between the stop's name and the time. */
  protected readonly after = computed(() => {
    const platform = this.way().platform;
    return platform ? ` · ${platform},` : ',';
  });

  constructor() {
    // another trip's way starts at the top
    afterRenderEffect(() => {
      this.trip();
      const calls = untracked(this.calls);
      if (calls) {
        calls.nativeElement.scrollTop = 0;
      }
    });
  }
}
