/** Reading the untrusted answers. */
type Fields = Record<string, unknown>;

export function fields(value: unknown): Fields | null {
  return typeof value === 'object' && value !== null ? (value as Fields) : null;
}

/** Epoch ms. */
export function instant(value: unknown): number | null {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? null : time;
}

export function knownZone(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return value;
  } catch {
    return null; // the device's own zone will have to do
  }
}
