import { Injectable, Provider, inject } from '@angular/core';
import { DateAdapter, MAT_DATE_FORMATS, MatDateFormats } from '@angular/material/core';
import { MatDatepickerIntl } from '@angular/material/datepicker';

import { HouseStore } from '../house/house.store';
import type { Language } from '../i18n/language';
import { TextService } from '../i18n/text.service';
import { SessionService } from '../session/session.service';
import { Day, addDays, dayFrom, daysInMonth, formatDay, partsOf } from './days';
import { dayTyped } from './typed';

/** Not empty: Material takes that for no date at all and reports no mistake. */
const INVALID = 'invalid';

/**
 * Lets Material's date picker work with a {@link Day}. A `Date` would be a point in time in the
 * zone of the browser, and Material's own adapter reads 03.04. as 4 March.
 */
@Injectable()
export class HouseDateAdapter extends DateAdapter<Day, Language> {
  private readonly house = inject(HouseStore);
  private readonly session = inject(SessionService);

  constructor() {
    super();
    this.setLocale(inject(TextService).language());
  }

  override getYear(day: Day): number {
    return partsOf(day).year;
  }

  override getMonth(day: Day): number {
    return partsOf(day).month;
  }

  override getDate(day: Day): number {
    return partsOf(day).date;
  }

  override getDayOfWeek(day: Day): number {
    return partsOf(day).weekday;
  }

  override getMonthNames(style: 'long' | 'short' | 'narrow'): string[] {
    return this.names(12, (index) => dayFrom(2026, index, 1), { month: style });
  }

  override getDateNames(): string[] {
    return this.names(31, (index) => dayFrom(2026, 0, index + 1), { day: 'numeric' }).map((name) =>
      name.replace('.', ''),
    );
  }

  override getDayOfWeekNames(style: 'long' | 'short' | 'narrow'): string[] {
    // 1 February 2026 is a Sunday
    return this.names(7, (index) => dayFrom(2026, 1, index + 1), { weekday: style });
  }

  override getYearName(day: Day): string {
    return String(this.getYear(day));
  }

  override getFirstDayOfWeek(): number {
    return 1;
  }

  override getNumDaysInMonth(day: Day): number {
    return daysInMonth(this.getYear(day), this.getMonth(day));
  }

  override clone(day: Day): Day {
    return day;
  }

  override createDate(year: number, month: number, date: number): Day {
    return dayFrom(year, month, date);
  }

  /** At the property, by the clock of the box. */
  override today(): Day {
    return this.house.time()!.day(this.session.now());
  }

  override parse(value: unknown): Day | null {
    const text = String(value ?? '').trim();
    return text ? (dayTyped(text) ?? INVALID) : null;
  }

  override format(day: Day, options: Intl.DateTimeFormatOptions): string {
    return formatDay(day, this.locale, options);
  }

  override addCalendarYears(day: Day, years: number): Day {
    return this.addCalendarMonths(day, years * 12);
  }

  /** The last day of the month when the wanted one doesn't exist there. */
  override addCalendarMonths(day: Day, months: number): Day {
    const { year, month, date } = partsOf(day);
    const first = partsOf(dayFrom(year, month + months, 1));
    return dayFrom(first.year, first.month, Math.min(date, daysInMonth(first.year, first.month)));
  }

  override addCalendarDays(day: Day, days: number): Day {
    return addDays(day, days);
  }

  override toIso8601(day: Day): string {
    return day;
  }

  override isDateInstance(value: unknown): boolean {
    return typeof value === 'string';
  }

  override isValid(day: Day): boolean {
    return /^\d{4}-\d{2}-\d{2}$/.test(day);
  }

  override invalid(): Day {
    return INVALID;
  }

  private names(
    count: number,
    day: (index: number) => Day,
    options: Intl.DateTimeFormatOptions,
  ): string[] {
    return Array.from({ length: count }, (_, index) => this.format(day(index), options));
  }
}

const NUMBERS: Intl.DateTimeFormatOptions = { day: '2-digit', month: '2-digit', year: 'numeric' };
const FORMATS: MatDateFormats = {
  parse: { dateInput: null },
  display: {
    dateInput: NUMBERS,
    monthLabel: { month: 'short' },
    monthYearLabel: { month: 'short', year: 'numeric' },
    dateA11yLabel: { day: 'numeric', month: 'long', year: 'numeric' },
    monthYearA11yLabel: { month: 'long', year: 'numeric' },
  },
};

@Injectable()
class DatePickerTexts extends MatDatepickerIntl {
  constructor() {
    super();
    const { t } = inject(TextService);
    this.calendarLabel = t('date.calendar');
    this.openCalendarLabel = t('date.open');
    this.closeCalendarLabel = t('date.close');
    this.prevMonthLabel = t('date.previousMonth');
    this.nextMonthLabel = t('date.nextMonth');
    this.prevYearLabel = t('date.previousYear');
    this.nextYearLabel = t('date.nextYear');
    this.prevMultiYearLabel = t('date.previousYears');
    this.nextMultiYearLabel = t('date.nextYears');
    this.switchToMonthViewLabel = t('date.chooseDay');
    this.switchToMultiYearViewLabel = t('date.chooseMonth');
  }
}

/** For a component with date pickers; made anew with it, in the language of that moment. */
export const HOUSE_DATES: Provider[] = [
  { provide: DateAdapter, useClass: HouseDateAdapter },
  { provide: MAT_DATE_FORMATS, useValue: FORMATS },
  { provide: MatDatepickerIntl, useClass: DatePickerTexts },
];
