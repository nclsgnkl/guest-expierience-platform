import { Day, dayFrom, partsOf } from './days';

/**
 * A typed date, always with the day first: `3.4.2026`, `03/04/26` or, on a keyboard with nothing
 * but digits, `03042026`. Undefined when there is no such day.
 */
export function dayTyped(text: string): Day | undefined {
  const trimmed = text.trim();
  const [, date, month, typedYear] =
    /^(\d{1,2})[.\/\- ]\s*(\d{1,2})[.\/\- ]\s*(\d{4}|\d{2})$/.exec(trimmed) ??
    /^(\d{2})(\d{2})(\d{4}|\d{2})$/.exec(trimmed) ??
    [];
  if (!date || !month || !typedYear) {
    return undefined;
  }
  const year = Number(typedYear) + (typedYear.length === 2 ? 2000 : 0);
  // before 1900 it is a typing mistake, and the year 9999 means "without departure"
  if (year < 1900 || year > 9998) {
    return undefined;
  }
  const day = dayFrom(year, Number(month) - 1, Number(date));
  const parts = partsOf(day);
  return parts.month === Number(month) - 1 && parts.date === Number(date) ? day : undefined;
}

/** A typed time as `09:30`, from `9:30`, `9.30`, `0930` or `9`. */
export function clockTyped(text: string): string | undefined {
  const [, hour, minute = '00'] =
    /^(\d{1,2})(?:[:.]?(\d{2}))?$/.exec(text.trim().replace(/\s*(uhr|h)$/i, '')) ?? [];
  return hour && Number(hour) < 24 && Number(minute) < 60
    ? `${hour.padStart(2, '0')}:${minute}`
    : undefined;
}
