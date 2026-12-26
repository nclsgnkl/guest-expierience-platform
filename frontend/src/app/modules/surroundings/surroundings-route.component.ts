import {
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  input,
  output,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { phosphorFlagFill } from '@ng-icons/phosphor-icons/fill';

import { LoadingSpinnerComponent } from '../../core/modules/loading-spinner.component';
import { ModuleLinkComponent } from '../../core/modules/module-link.component';
import type { Filter, GuestPlace } from './places';
import { endsOf, isRing, type OpenRoute } from './route';
import { fill, type SurroundingsTexts } from './surroundings.texts';

/** The way of a line, stop by stop, in place of the stop it was opened at. */
@Component({
  selector: 'app-surroundings-route',
  imports: [LoadingSpinnerComponent, ModuleLinkComponent, NgIcon],
  viewProviders: [provideIcons({ phosphorFlagFill })],
  templateUrl: './surroundings-route.component.html',
  styleUrl: './surroundings-route.component.css',
})
export class SurroundingsRouteComponent {
  readonly open = input.required<OpenRoute>();
  /** The guest's stop. */
  readonly place = input.required<GuestPlace>();
  /** There is a map with the way on it. */
  readonly drawn = input.required<boolean>();
  readonly texts = input.required<SurroundingsTexts>();
  /** Those in use, for the way back from the departures. */
  readonly filters = input.required<readonly Filter[]>();
  readonly closed = output<void>();

  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');

  protected readonly name = computed(() =>
    fill(this.texts().lineNamed, { line: this.open().line }),
  );

  protected readonly title = computed(() => {
    const { route } = this.open();
    if (route === null) {
      return this.name();
    }
    const ends = endsOf(route);
    return isRing(route) ? fill(this.texts().ringLine, { end: ends }) : ends;
  });

  /** What the picture leaves out. */
  protected readonly notes = computed(() => {
    const { route } = this.open();
    const texts = this.texts();
    const only = route?.points[route.here]!.only ?? null;
    return [
      ...(route === null || only === null
        ? []
        : [isRing(route) ? texts.onlyOneWayHere : fill(texts.onlyTowardsHere, { end: only })]),
      ...(route?.varies ? [texts.varies] : []),
    ];
  });

  protected readonly stops = computed(() => {
    const { route } = this.open();
    const texts = this.texts();
    return (route?.points ?? []).map(({ name, only }, i) => ({
      name,
      here: i === route!.here,
      // a ring ends where it begins
      end: route!.ends.includes(i) || (isRing(route!) && i === route!.points.length - 1),
      only: only && (isRing(route!) ? texts.onlyOneWay : fill(texts.onlyTowards, { end: only })),
    }));
  });

  constructor() {
    let shown = false;
    afterRenderEffect(() => {
      const list = this.scroller()?.nativeElement;
      if (!list || shown) {
        return;
      }
      shown = true;
      const here = list.querySelector<HTMLElement>('.route__stop--here')!;
      list.scrollTop = here.offsetTop - (list.clientHeight - here.offsetHeight) / 2;
    });
  }
}
