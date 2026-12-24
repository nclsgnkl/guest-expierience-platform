import { Component, computed, input } from '@angular/core';

import type { Condition } from './forecast';
import { gradientsOf, shapesOf, type Paint, type PictureSize } from './pictures';

let instances = 0;

/**
 * A weather condition as a picture: large and soft beside "now", small and firm
 * as the symbol of an hour or a day. Decorative: the condition has to stand
 * beside it as text or in an accessible name. As wide as it is styled.
 */
@Component({
  selector: 'app-weather-picture',
  templateUrl: './weather-picture.component.html',
  styleUrl: './weather-picture.component.css',
})
export class WeatherPictureComponent {
  readonly condition = input.required<Condition>();
  readonly night = input(false);
  readonly size = input<PictureSize>('symbol');

  protected readonly shapes = computed(() => shapesOf(this.condition(), this.night(), this.size()));
  protected readonly gradients = computed(() => gradientsOf(this.shapes()));

  /** Ids count in the whole document, where several pictures stand side by side. */
  protected readonly id = `weather-picture-${++instances}-`;

  protected fill(paint: Paint): string {
    return paint.gradient ? `url(#${this.id}${paint.gradient})` : paint.color!;
  }
}
