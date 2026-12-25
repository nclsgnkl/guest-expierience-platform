import type { Language } from '../i18n/text.service';

const LOCALES: Record<Language, string> = { de: 'de-DE', en: 'en-GB' };
const HALF_A_YEAR_MS = 183 * 24 * 60 * 60_000;

/** Writes points in time as they are at the property, wherever the browser is. */
export class HouseTime {
  private readonly locale: string;

  constructor(
    private readonly zone: string,
    private readonly language: Language,
  ) {
    this.locale = LOCALES[language];
  }

  /** `2026-12-25`: equal on the same day at the property. */
  day(at: Date): string {
    return this.format(at, { year: 'numeric', month: '2-digit', day: '2-digit' }, 'en-CA');
  }

  /** `11:00` */
  time(at: Date): string {
    return this.format(at, { hour: '2-digit', minute: '2-digit' });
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

  private format(at: Date, options: Intl.DateTimeFormatOptions, locale = this.locale): string {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone: this.zone }).format(at);
  }
}
