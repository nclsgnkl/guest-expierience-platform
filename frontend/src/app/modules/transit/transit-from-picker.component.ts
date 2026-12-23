import { Component, computed, input, output, signal } from '@angular/core';
import { NgIcon } from '@ng-icons/core';

import { dayName, days, slots } from './from-time';
import type { TransitTexts } from './transit.texts';

/** Day of the coming week, then a full or half hour: one tap on it applies. */
@Component({
  selector: 'app-transit-from-picker',
  imports: [NgIcon],
  templateUrl: './transit-from-picker.component.html',
  styleUrl: './transit-from-picker.component.css',
})
export class TransitFromPickerComponent {
  readonly texts = input.required<TransitTexts>();
  readonly from = input.required<string | null>();
  readonly now = input.required<number>();
  readonly timeZone = input.required<string>();
  /** Without the box: only the chosen time is there. */
  readonly locked = input(false);
  readonly chosen = output<string>();

  private readonly tappedDay = signal<string | null>(null);
  private readonly unfolded = signal<boolean | null>(null);

  private readonly week = computed(() => days(this.now(), this.timeZone()));

  /** The tapped day, else that of the chosen time, else the first with a time left. */
  protected readonly day = computed(() => {
    const week = this.week();
    const wanted = this.tappedDay() ?? this.from()?.slice(0, 10);
    if (wanted && week.includes(wanted)) {
      return wanted;
    }
    const left = slots(week[0]!, this.now(), this.timeZone()).some((slot) => slot.open);
    return week[left ? 0 : 1]!;
  });

  protected readonly near = computed(() =>
    this.week()
      .slice(0, 2)
      .map((day, ahead) => ({
        day,
        label: ahead === 0 ? this.texts().today : this.texts().tomorrowDay,
      })),
  );

  protected readonly later = computed(() =>
    this.week()
      .slice(2)
      .map((day) => ({ day, ...dayName(day, this.texts().locale) })),
  );

  /** The chosen of the later days, to name on the button that unfolds them. */
  protected readonly other = computed(() => this.later().find(({ day }) => day === this.day()));

  protected readonly showLater = computed(() => this.unfolded() ?? this.other() !== undefined);

  protected readonly slots = computed(() => slots(this.day(), this.now(), this.timeZone()));

  protected tapDay(day: string): void {
    this.tappedDay.set(day);
    this.unfolded.set(null);
  }

  protected unfold(): void {
    this.unfolded.set(!this.showLater());
  }
}
