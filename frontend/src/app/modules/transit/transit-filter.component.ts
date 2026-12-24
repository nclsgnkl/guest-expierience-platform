import { CdkTrapFocus } from '@angular/cdk/a11y';
import { CdkConnectedOverlay, CdkOverlayOrigin } from '@angular/cdk/overlay';
import { Component, computed, input, linkedSignal, model } from '@angular/core';
import { NgIcon } from '@ng-icons/core';

import type { Target } from './departures';
import { EasedWidthDirective } from './eased-width.directive';
import { fromLabel } from './from-time';
import { TransitFromPickerComponent } from './transit-from-picker.component';
import type { TransitTexts } from './transit.texts';

/** A filter that picks one of a list. */
interface ListFilter {
  readonly which: 'line' | 'direction';
  readonly icon: string;
  readonly name: string;
  readonly remove: string;
  readonly options: readonly Option[];
  /** Says which choice narrows the options; `null` when they are all there are. */
  readonly hint: string | null;
  /** Whether there is anything to choose between, narrowed or not. */
  readonly offered: boolean;
  readonly chosen: Option | null;
  readonly stays: boolean;
}

interface Option {
  readonly key: string;
  readonly label: string;
}

/**
 * The filters above the departures, line, direction and start time: a button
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
  readonly lines = input.required<readonly string[]>();
  readonly line = model<string | null>(null);
  readonly targets = input.required<readonly Target[]>();
  readonly picked = model<Target | null>(null);
  /** What the other of the two filters leaves of each list; `null`: it narrows nothing. */
  readonly matchingLines = input<readonly string[] | null>(null);
  readonly matchingTargets = input<readonly Target[] | null>(null);
  /** The chosen start time (`from-time.ts`); `null` is now. */
  readonly from = model<string | null>(null);
  readonly now = input.required<number>();
  readonly timeZone = input.required<string>();
  /** Without the box: nothing can be chosen, and removed only what does not stay. */
  readonly locked = input(false);
  readonly lineStays = input(false);
  readonly directionStays = input(false);
  readonly fromStays = input(false);

  /** Line and direction, each from two entries on, however few the other one leaves. */
  protected readonly lists = computed<readonly ListFilter[]>(() => {
    const texts = this.texts();
    const line = this.line();
    const picked = this.picked();
    const matchingLines = this.matchingLines();
    const matchingTargets = this.matchingTargets();
    const lists: ListFilter[] = [
      {
        which: 'line',
        icon: 'phosphorBus',
        name: texts.line,
        remove: texts.removeLine,
        options: (matchingLines ?? this.lines()).map((name) => ({ key: name, label: name })),
        hint: matchingLines && picked && texts.onlyLines.replace('{direction}', () => picked.label),
        offered: this.lines().length > 1,
        chosen: line === null ? null : { key: line, label: line },
        stays: this.lineStays(),
      },
      {
        which: 'direction',
        icon: 'phosphorMapPin',
        name: texts.direction,
        remove: texts.removeDirection,
        options: (matchingTargets ?? this.targets()).map(({ station, label }) => ({
          key: station,
          label,
        })),
        hint:
          matchingTargets && line !== null
            ? texts.onlyDirections.replace('{line}', () => line)
            : null,
        offered: this.targets().length > 1,
        chosen: picked && { key: picked.station, label: picked.label },
        stays: this.directionStays(),
      },
    ];
    return lists.filter(({ offered, chosen }) => offered || chosen !== null);
  });

  /** A list that goes takes its popover along and must not come back open. */
  protected readonly open = linkedSignal<
    readonly ListFilter[],
    ListFilter['which'] | 'from' | null
  >({
    source: this.lists,
    computation: (lists, previous) => {
      const open = previous?.value ?? null;
      return open === 'from' || lists.some(({ which }) => which === open) ? open : null;
    },
  });

  protected readonly fromText = computed(() => {
    const from = this.from();
    return from === null
      ? this.texts().fromNow
      : fromLabel(from, this.now(), this.timeZone(), this.texts());
  });

  protected toggle(which: ListFilter['which'] | 'from'): void {
    this.open.update((open) => (open === which ? null : which));
  }

  protected close(): void {
    this.open.set(null);
  }

  protected choose({ which }: ListFilter, key: string | null): void {
    if (which === 'line') {
      this.line.set(key);
    } else {
      this.picked.set(this.targets().find(({ station }) => station === key) ?? null);
    }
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
