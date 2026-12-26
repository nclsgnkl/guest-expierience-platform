import { Component, computed, input, output, signal } from '@angular/core';
import { NgIcon } from '@ng-icons/core';

import { ModuleImageDirective } from '../../core/modules/module-image.directive';
import { ModuleLinkComponent } from '../../core/modules/module-link.component';
import { qrSymbol } from '../../core/modules/qr-symbol';
import { todayText, weekText, type Moment } from './opening-hours';
import { distanceTexts, kindOf, phoneTarget, type Filter, type GuestPlace } from './places';
import { SurroundingsBadgeComponent } from './surroundings-badge.component';
import { fill, type SurroundingsTexts } from './surroundings.texts';

/** One place or stop, with a QR code to go on with on the phone. */
@Component({
  selector: 'app-surroundings-place',
  imports: [ModuleImageDirective, ModuleLinkComponent, NgIcon, SurroundingsBadgeComponent],
  templateUrl: './surroundings-place.component.html',
  styleUrl: './surroundings-place.component.css',
})
export class SurroundingsPlaceComponent {
  readonly place = input.required<GuestPlace>();
  readonly moment = input.required<Moment>();
  /** Who signs the note. */
  readonly signature = input.required<string | null>();
  /** What to know about the times. */
  readonly hoursNote = input.required<string>();
  readonly texts = input.required<SurroundingsTexts>();
  /** Those in use, for the way back from the departures of a stop. */
  readonly filters = input.required<readonly Filter[]>();
  readonly locksLines = input.required<boolean>();
  /** The line whose way the guest wants to see. */
  readonly lineOpened = output<string>();
  readonly closed = output<void>();

  protected readonly category = computed(() => kindOf(this.place(), this.texts()));
  protected readonly distance = computed(() => distanceTexts(this.texts())(this.place().distance));

  protected readonly hours = computed(() => {
    const { hours } = this.place();
    const texts = this.texts();
    return hours && { today: todayText(hours, this.moment(), texts), week: weekText(hours, texts) };
  });

  protected readonly quote = computed(() => {
    const { note } = this.place();
    return note && fill(this.texts().quote, { note });
  });

  protected readonly photos = computed(() => {
    const { name, images } = this.place();
    return images.map((id, i) => ({
      id,
      name: fill(this.texts().photo, { name, n: i + 1, total: images.length }),
    }));
  });
  /** The picture swiped to. */
  protected readonly photo = signal(0);

  protected readonly target = computed(() => {
    const { address, caption } = phoneTarget(this.place(), this.texts());
    return {
      code: qrSymbol(address),
      caption,
      label: fill(this.texts().qr, { name: this.place().name }),
    };
  });

  protected swiped({ target }: Event): void {
    const { scrollLeft, clientWidth } = target as HTMLElement;
    this.photo.set(Math.round(scrollLeft / clientWidth) || 0);
  }
}
