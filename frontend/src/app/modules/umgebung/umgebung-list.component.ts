import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { NgIcon } from '@ng-icons/core';

import { LoadingSpinnerComponent } from '../../core/modules/loading-spinner.component';
import { ModuleImageDirective } from '../../core/modules/module-image.directive';
import { todayText, type Moment } from './opening-hours';
import { distanceTexts, kindOf, type GuestPlace } from './places';
import { UmgebungBadgeComponent } from './umgebung-badge.component';
import { fill, type UmgebungTexts } from './umgebung.texts';

/** Drawn at first, and more each time the guest nears the end. */
export const ROWS = 50;
/** Near is this many heights of the list before it. */
const AHEAD = 3;

/** The places of the chosen filters; every choice starts at the top with a list of its own. */
@Component({
  selector: 'app-umgebung-list',
  imports: [LoadingSpinnerComponent, ModuleImageDirective, NgIcon, UmgebungBadgeComponent],
  templateUrl: './umgebung-list.component.html',
  styleUrl: './umgebung-list.component.css',
})
export class UmgebungListComponent {
  /** In their order. */
  readonly places = input.required<readonly GuestPlace[]>();
  readonly moment = input.required<Moment>();
  readonly loadingMore = input.required<boolean>();
  readonly texts = input.required<UmgebungTexts>();
  /** The id of the place the guest tapped. */
  readonly opened = output<string>();

  private readonly scroller = viewChild.required<ElementRef<HTMLElement>>('scroller');
  private readonly limit = signal(ROWS);
  private readonly distance = computed(() => distanceTexts(this.texts()));

  protected readonly count = computed(() => {
    const texts = this.texts();
    const n = this.places().length;
    const [one, several] = this.places().every(({ category }) => category === 'stops')
      ? [texts.onlyStop, texts.onlyStops]
      : [texts.onePlace, texts.places];
    return n === 1 ? one : fill(several, { n: n.toLocaleString(texts.locale) });
  });

  protected readonly order = computed(() => {
    const places = this.places();
    const mixed = places[0]?.recommended === true && places.at(-1)?.recommended === false;
    return mixed ? this.texts().recommendedFirst : this.texts().nearestFirst;
  });

  protected readonly rows = computed(() => {
    const texts = this.texts();
    const distance = this.distance();
    const moment = this.moment();
    return this.places()
      .slice(0, this.limit())
      .map((place) => ({
        ...place,
        category: kindOf(place, texts),
        distance: distance(place.distance),
        today: place.hours && todayText(place.hours, moment, texts),
        image: place.images[0] ?? null,
        lines:
          place.lines && place.lines.length > 0
            ? `${place.lines.length === 1 ? texts.oneLine : texts.lines} ${place.lines.join(', ')}`
            : null,
      }));
  });

  protected readonly all = computed(() => this.limit() >= this.places().length);

  constructor() {
    const destroyed = inject(DestroyRef);
    // not from the template: there every step of a swipe would check all rows
    afterNextRender(() => {
      const element = this.scroller().nativeElement;
      const near = () => {
        const rest = element.scrollHeight - element.scrollTop - element.clientHeight;
        if (!this.all() && rest < AHEAD * element.clientHeight) {
          this.limit.update((limit) => limit + ROWS);
        }
      };
      element.addEventListener('scroll', near, { passive: true });
      destroyed.onDestroy(() => element.removeEventListener('scroll', near));
    });
  }
}
