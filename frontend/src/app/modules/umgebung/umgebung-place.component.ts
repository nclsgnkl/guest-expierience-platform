import { Component, computed, input, output, signal } from '@angular/core';
import { NgIcon } from '@ng-icons/core';

import { ModuleImageDirective } from '../../core/modules/module-image.directive';
import { qrSymbol } from '../../core/modules/qr-symbol';
import { todayText, weekText, type Moment } from './opening-hours';
import { CATEGORIES, distanceTexts, phoneTarget, type GuestPlace } from './places';
import { UmgebungBadgeComponent } from './umgebung-badge.component';
import { fill, type UmgebungTexts } from './umgebung.texts';

/** One place, with a QR code to go on with on the phone. */
@Component({
  selector: 'app-umgebung-place',
  imports: [ModuleImageDirective, NgIcon, UmgebungBadgeComponent],
  templateUrl: './umgebung-place.component.html',
  styleUrl: './umgebung-place.component.css',
})
export class UmgebungPlaceComponent {
  readonly place = input.required<GuestPlace>();
  readonly moment = input.required<Moment>();
  /** Who signs the note. */
  readonly signature = input.required<string | null>();
  /** What to know about the times. */
  readonly hoursNote = input.required<string>();
  readonly texts = input.required<UmgebungTexts>();
  readonly closed = output<void>();

  protected readonly icon = computed(() => CATEGORIES[this.place().category].icon);
  protected readonly category = computed(() => this.texts()[CATEGORIES[this.place().category].one]);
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
