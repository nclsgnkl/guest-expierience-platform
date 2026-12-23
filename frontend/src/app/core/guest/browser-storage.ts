/** `localStorage` throws rather than being absent in some privacy modes. */
export function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
