import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { RoomDto } from '@gxp/api-client';

import { TextService } from '../core/i18n/text.service';
import { addDays, formatDay, partsOf } from '../core/time/days';
import type { HouseTime } from '../core/time/house-time';
import { Period, StayEntry, barsOf } from './stays.model';

/** Who is in which room on which days. Every bar opens its stay. */
@Component({
  selector: 'app-timeline',
  imports: [RouterLink],
  template: `
    <div class="timeline" [style.--days]="period().days">
      <!-- the names of the bars say their dates -->
      <div class="days" aria-hidden="true">
        @for (day of days(); track day.day) {
          <span class="day" [class.day--today]="day.isToday">
            {{ day.weekday }}<b class="day__date">{{ day.date }}</b>
          </span>
        }
      </div>
      <ul class="rooms">
        @for (room of rows(); track room.id) {
          <li class="room">
            <span class="room__name">{{ room.name }}</span>
            <div class="room__days">
              @if (todayIndex() >= 0) {
                <span class="today" [style.--index]="todayIndex()"></span>
              }
              @for (bar of room.bars; track bar.entry.id) {
                <a
                  class="bar"
                  [class]="'bar--' + bar.entry.state"
                  [style.left.%]="bar.left"
                  [style.width.%]="bar.width"
                  [routerLink]="['/stays', bar.entry.id]"
                  [attr.aria-label]="nameOf(bar.entry)"
                  [title]="nameOf(bar.entry)"
                >
                  <span class="bar__guest">{{ bar.entry.guest }}</span>
                </a>
              }
            </div>
          </li>
        }
      </ul>
    </div>
  `,
  styleUrl: './timeline.component.css',
})
export class TimelineComponent {
  readonly rooms = input.required<readonly RoomDto[]>();
  readonly entries = input.required<readonly StayEntry[]>();
  readonly period = input.required<Period>();
  readonly now = input.required<Date>();
  readonly time = input.required<HouseTime>();

  private readonly texts = inject(TextService);

  protected readonly days = computed(() => {
    const today = this.time().day(this.now());
    return Array.from({ length: this.period().days }, (_, index) => {
      const day = addDays(this.period().start, index);
      return {
        day,
        date: partsOf(day).date,
        weekday: formatDay(day, this.texts.language(), { weekday: 'short' }).slice(0, 2),
        isToday: day === today,
      };
    });
  });
  protected readonly todayIndex = computed(() => this.days().findIndex((day) => day.isToday));
  protected readonly rows = computed(() =>
    this.rooms().map((room) => ({
      id: room.id!,
      name: room.displayName,
      bars: barsOf(room.id!, this.entries(), this.period(), this.time()),
    })),
  );

  /** The guest alone may not fit in. */
  protected nameOf({ guest, from, until }: StayEntry): string {
    const write = (at: Date) => this.time().dateTime(at, this.now());
    return `${guest}, ${write(from)} – ${until ? write(until) : this.texts.t('stays.noDeparture')}`;
  }
}
