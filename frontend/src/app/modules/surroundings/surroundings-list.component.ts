import { Component, computed, input, output } from '@angular/core';
import { NgIcon } from '@ng-icons/core';

import { ModuleImageDirective } from '../../core/modules/module-image.directive';
import { todayText, type Moment } from './opening-hours';
import { distanceTexts, kindOf, type GuestPlace } from './places';
import { SurroundingsBadgeComponent } from './surroundings-badge.component';
import { fill, type SurroundingsTexts } from './surroundings.texts';

/** The places of the chosen filters; every choice starts at the top with a list of its own. */
@Component({
  selector: 'app-surroundings-list',
  imports: [ModuleImageDirective, NgIcon, SurroundingsBadgeComponent],
  templateUrl: './surroundings-list.component.html',
  styleUrl: './surroundings-list.component.css',
})
export class SurroundingsListComponent {
  /** In their order. */
  readonly places = input.required<readonly GuestPlace[]>();
  readonly moment = input.required<Moment>();
  readonly texts = input.required<SurroundingsTexts>();
  /** The id of the place the guest tapped. */
  readonly opened = output<string>();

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
    return this.places().map((place) => ({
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
}
