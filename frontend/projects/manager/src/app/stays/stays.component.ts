import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { ManagerStaysService } from '@gxp/api-client';
import { NgIcon } from '@ng-icons/core';
import { firstValueFrom } from 'rxjs';

import { HouseStore } from '../core/house/house.store';
import { TextKey, TextService } from '../core/i18n/text.service';
import { Reading } from '../core/page/reading';
import { Day, addDays, formatDay, partsOf } from '../core/time/days';
import { Span, dayInNext, periodAround, stayListOf } from './stays.model';
import { StayTableComponent } from './stay-table.component';
import { TimelineComponent } from './timeline.component';

/** All stays, as a timeline and a list; the phone shows only the list. The editor opens over it. */
@Component({
  selector: 'app-stays',
  imports: [NgIcon, RouterLink, RouterOutlet, StayTableComponent, TimelineComponent],
  templateUrl: './stays.component.html',
  styleUrl: './stays.component.css',
})
export class StaysComponent {
  private readonly stays = inject(ManagerStaysService);
  private readonly texts = inject(TextService);
  private readonly house = inject(HouseStore);
  protected readonly t = this.texts.t;

  protected readonly reading = new Reading(async () => {
    const [stays] = await Promise.all([firstValueFrom(this.stays.listStays()), this.house.load()]);
    return stays;
  });
  protected readonly view = computed(() => {
    const house = this.house.current();
    const time = this.house.time();
    const read = this.reading.current();
    if (!house || !time || !read) {
      return undefined;
    }
    const { current, past } = stayListOf(house.rooms, read.value, read.at, time);
    return {
      rooms: house.rooms,
      time,
      now: read.at,
      today: time.day(read.at),
      current,
      past,
      all: [...current, ...past],
    };
  });

  protected readonly spans: readonly { span: Span; label: TextKey }[] = [
    { span: 'weeks', label: 'stays.weeks' },
    { span: 'month', label: 'stays.month' },
  ];
  protected readonly span = signal<Span>('weeks');
  /** Undefined: the timeline stays with today. */
  private readonly shownDay = signal<Day | undefined>(undefined);
  protected readonly period = computed(() =>
    periodAround(this.shownDay() ?? this.view()!.today, this.span()),
  );
  protected readonly showsPast = signal(false);

  protected periodText(): string {
    const { start, days } = this.period();
    const language = this.texts.language();
    if (this.span() === 'month') {
      return formatDay(start, language, { month: 'long', year: 'numeric' });
    }
    const otherYear = partsOf(start).year !== partsOf(this.view()!.today).year;
    return this.t('stays.period', {
      from: formatDay(start, language, { day: 'numeric', month: 'long' }),
      to: formatDay(addDays(start, days - 1), language, {
        day: 'numeric',
        month: 'long',
        year: otherYear ? 'numeric' : undefined,
      }),
    });
  }

  protected step(direction: 1 | -1): void {
    this.shownDay.set(dayInNext(this.period(), direction, this.span()));
  }

  protected showToday(): void {
    this.shownDay.set(undefined);
  }
}
