import { Component, computed, input } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';

import type { Coordinates } from '../../core/modules/module-api';
import {
  FAR_METRES,
  metresBetween,
  nearestCity,
  positionOf,
  positionText,
  turned,
} from './position';
import { surroundingsWords } from './words';

/** As far as the map of the guest screen reaches. */
const MAP_METRES = 250_000;

/**
 * Takes coordinates or a map link and says at once where that is, so that somebody notices a
 * mistake before the box loads the map of another country. Nothing is asked on the internet.
 */
@Component({
  selector: 'app-position-field',
  imports: [ReactiveFormsModule],
  template: `
    @let place = found();
    <label class="field__label" [for]="name()">{{ label() }}</label>
    <input
      class="field__input"
      autocomplete="off"
      spellcheck="false"
      [id]="name()"
      [formControl]="control()"
      [attr.aria-describedby]="name() + '-note'"
      [attr.aria-invalid]="!!problem()"
    />
    <div class="field__note" role="status" [id]="name() + '-note'">
      @if (place) {
        <span class="read">{{ words.degrees(place.at) }}</span>
        <span class="read where">{{ where() }}</span>
        @if (place.other) {
          <span class="problem">{{ t('turned', { place: words.whereabouts(place.other) }) }}</span>
          <button type="button" class="button turn" (click)="turn(place.other)">
            {{ t('turn') }}
          </button>
        } @else if (place.isFar) {
          <span class="problem">{{ t(property() ? 'beyondMap' : 'farFromCities') }}</span>
        }
        @if (place.isMiddle) {
          <span class="problem">{{ t('middle') }}</span>
        }
      } @else if (problem() ?? unread(); as text) {
        <span class="problem">{{ text }}</span>
      }
      @if (!place) {
        {{ t('positionNote') }}
        {{ t('positionStays') }}
      }
    </div>
  `,
  styles: `
    :host {
      display: grid;
      gap: 0.375rem;
    }

    .read {
      display: block;
      color: var(--color-text);
      font-size: 0.9375rem;
    }

    .where {
      font-weight: 600;
    }

    .turn {
      margin-top: 0.375rem;
    }
  `,
})
export class PositionFieldComponent {
  /** The id of the input. */
  readonly name = input.required<string>();
  readonly label = input.required<string>();
  readonly control = input.required<FormControl<string>>();
  /** What the control holds now. */
  readonly value = input.required<string>();
  /** Where the property is, for the position of a place. */
  readonly property = input<Coordinates>();
  readonly problem = input<string>();

  protected readonly words = surroundingsWords();
  protected readonly t = this.words.t;

  private readonly result = computed(() => positionOf(this.value()));
  protected readonly found = computed(() => {
    const read = this.result();
    if (typeof read !== 'object') {
      return undefined;
    }
    const { at, isMiddle } = read;
    const property = this.property();
    return {
      at,
      isMiddle,
      isFar: property
        ? metresBetween(property, at) > MAP_METRES
        : nearestCity(at).metres > FAR_METRES,
      other: turned(at),
    };
  });
  protected readonly where = computed(() => {
    const { at } = this.found()!;
    const property = this.property();
    const city = this.words.whereabouts(at);
    return property
      ? `${this.t('fromProperty', { distance: this.words.distance(metresBetween(property, at)) })}, ${city}`
      : city;
  });
  protected readonly unread = computed(() => {
    const read = this.result();
    return typeof read === 'string' && read !== 'none' ? this.t(read) : undefined;
  });

  protected turn(other: Coordinates): void {
    this.control().setValue(positionText(other));
  }
}
