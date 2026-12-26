import { inPreview } from '../preview/preview';

/**
 * `null` where there is none: `localStorage` throws rather than being absent in some privacy
 * modes, and what is there while a manager looks at the preview belongs to a kiosk.
 */
export function storage(): Storage | null {
  if (inPreview()) {
    return null;
  }
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
