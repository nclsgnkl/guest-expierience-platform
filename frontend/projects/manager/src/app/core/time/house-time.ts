import { LOCALES, type Language } from '../i18n/language';
import type { Day } from './days';

const DAY_MS = 24 * 60 * 60_000;
const HALF_A_YEAR_MS = 183 * DAY_MS;

/** Writes and reads points in time as they are at the property, wherever the browser is. */
export class HouseTime {
  private readonly locale: string;

  constructor(
    private readonly zone: string,
    private readonly language: Language,
  ) {
    this.locale = LOCALES[language];
  }

  /** `2026-12-25`: equal on the same day at the property. */
  day(at: Date): Day {
    return this.format(at, { year: 'numeric', month: '2-digit', day: '2-digit' }, 'en-CA');
  }

  /** `11:00` */
  time(at: Date): string {
    return this.format(at, { hour: '2-digit', minute: '2-digit' });
  }

  /**
   * The point in time at which the clock at the property shows this. A time that the change to
   * summer time skips counts on from before it (02:30 becomes 03:30); of one that comes twice in
   * autumn it is the first.
   */
  at(day: Day, clock: string): Date {
    const wanted = Date.parse(`${day}T${clock}Z`);
    const before = this.offset(wanted - DAY_MS);
    const after = this.offset(wanted + DAY_MS);
    const first = wanted - Math.max(before, after);
    const second = wanted - Math.min(before, after);
    return new Date(
      [first, second].find((time) => time + this.offset(time) === wanted) ?? wanted - before,
    );
  }

  /** `Freitag, 25. Dezember` */
  longDate(at: Date): string {
    return this.format(at, { weekday: 'long', day: 'numeric', month: 'long' });
  }

  /** `Fr, 25.12.`, with the year when it is far from now. */
  date(at: Date, now: Date): string {
    const far = Math.abs(at.getTime() - now.getTime()) > HALF_A_YEAR_MS;
    const weekday = this.format(at, { weekday: 'short' }).replace('.', '');
    const date = this.format(at, {
      day: this.language === 'de' ? '2-digit' : 'numeric',
      month: this.language === 'de' ? '2-digit' : 'short',
      year: far ? 'numeric' : undefined,
    });
    return `${weekday}, ${date}`;
  }

  /** `Fr, 25.12., 11:00` */
  dateTime(at: Date, now: Date): string {
    return `${this.date(at, now)}, ${this.time(at)}`;
  }

  /** How far the clock at the property is ahead of UTC, in milliseconds. */
  private offset(time: number): number {
    const at = new Date(time);
    const seconds = this.format(at, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    return Date.parse(`${this.day(at)}T${seconds}Z`) - Math.floor(time / 1000) * 1000;
  }

  private format(at: Date, options: Intl.DateTimeFormatOptions, locale = this.locale): string {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone: this.zone }).format(at);
  }
}
