import { Injectable, signal } from '@angular/core';

import type { LiveSource } from '../modules/module-api';
import { storage } from './browser-storage';

export const MODULE_DATA_PREFIX = 'gxp.cache.module.';
/** A longer answer is only held in memory. */
export const MODULE_DATA_MAX_CHARS = 500_000;
/** The storage is a memory card: an entry is not written more often than this. */
export const MODULE_DATA_WRITE_MS = 5 * 60_000;
/** A stored answer from further in the future: the clock was set back, its age is unknown. */
const CLOCK_SLACK_MS = 60_000;

/** The module content an answer belongs to, as text. */
export function contentKey(content: object | null): string {
  return JSON.stringify(content);
}

/** The same for a widget: what is set in it counts as well. */
export function widgetContentKey(content: object | null, settingsVersion: string | null): string {
  return JSON.stringify([content, settingsVersion]);
}

/** The entry of a widget; a section's is its module key. */
export function widgetKey(module: string, widget: string): string {
  return `${module}/${widget}`;
}

interface Held {
  readonly content: string;
  readonly data: unknown;
  readonly receivedAt: number;
  /** By the monotonic clock; `null`: not in this run. */
  readonly writtenAt: number | null;
}

/** `raw` is the answer as it came: whoever reads it back parses it again. */
interface StoredRecord {
  readonly stay: string;
  readonly content: string;
  readonly raw: unknown;
  readonly receivedAt: number;
}

/**
 * The last usable live answer per entry (a section's basic view, a widget), in
 * memory and as a copy in the browser's storage. `GuestDataService` says whose
 * stay it is and which entries may exist; everything else is deleted at once
 * and not taken any more. Each record names its stay and content, so one that
 * outlived a deletion (power cut) is still not read. Nothing here logs.
 */
@Injectable({ providedIn: 'root' })
export class ModuleDataStore {
  private readonly held = new Map<string, Held>();
  private stay: string | null = null;
  private contents: ReadonlyMap<string, string> = new Map();

  private readonly _epoch = signal(Math.floor(Math.random() * 1e9));
  /**
   * Counts the stays: whatever was asked for or shown under an earlier one is void.
   * Starts anywhere, because the browser's history outlives a reload (`Jump`).
   */
  readonly epoch = this._epoch.asReadonly();

  /** `stay` is `null` without a guest; `contents` maps every entry to its current content. */
  admit(stay: string | null, contents: ReadonlyMap<string, string>): void {
    if (stay !== this.stay) {
      this.held.clear();
      this._epoch.update((count) => count + 1);
    }
    this.stay = stay;
    this.contents = stay === null ? new Map() : contents;
    for (const [entry, { content }] of this.held) {
      if (!this.admits(entry, content)) {
        this.held.delete(entry);
      }
    }
    for (const entry of storedEntries()) {
      if (this.contents.has(entry)) {
        this.read(entry); // deletes what does not belong here
      } else {
        storage()?.removeItem(MODULE_DATA_PREFIX + entry);
      }
    }
  }

  clear(): void {
    this.admit(null, new Map());
  }

  admits(entry: string, content: string): boolean {
    return this.contents.get(entry) === content;
  }

  get(
    entry: string,
    content: string,
    source: LiveSource,
  ): { data: unknown; receivedAt: number } | null {
    if (!this.admits(entry, content)) {
      return null;
    }
    const held = this.held.get(entry);
    if (held) {
      return { data: held.data, receivedAt: held.receivedAt };
    }
    const record = this.read(entry);
    if (record === null) {
      return null;
    }
    const data = source.parse(record.raw);
    if (data === null) {
      this.drop(entry);
      return null;
    }
    this.held.set(entry, { content, data, receivedAt: record.receivedAt, writtenAt: null });
    return { data, receivedAt: record.receivedAt };
  }

  /** `epoch` is the one the answer was asked for in. */
  put(
    entry: string,
    epoch: number,
    answer: { content: string; data: unknown; raw: unknown; receivedAt: number },
  ): void {
    const { content, data, raw, receivedAt } = answer;
    if (epoch !== this._epoch() || this.stay === null || !this.admits(entry, content)) {
      return;
    }
    let writtenAt = this.held.get(entry)?.writtenAt ?? null;
    if (writtenAt === null || performance.now() - writtenAt >= MODULE_DATA_WRITE_MS) {
      writtenAt = performance.now();
      write(entry, { stay: this.stay, content, raw, receivedAt });
    }
    this.held.set(entry, { content, data, receivedAt, writtenAt });
  }

  drop(entry: string): void {
    this.held.delete(entry);
    storage()?.removeItem(MODULE_DATA_PREFIX + entry);
  }

  /** Makes room for the property's content; what is in memory stays. */
  dropStored(): void {
    for (const entry of storedEntries()) {
      storage()?.removeItem(MODULE_DATA_PREFIX + entry);
    }
  }

  private read(entry: string): StoredRecord | null {
    const raw = storage()?.getItem(MODULE_DATA_PREFIX + entry);
    if (raw == null) {
      return null;
    }
    const record = parseRecord(raw);
    if (
      record === null ||
      record.stay !== this.stay ||
      !this.admits(entry, record.content) ||
      record.receivedAt > Date.now() + CLOCK_SLACK_MS
    ) {
      storage()?.removeItem(MODULE_DATA_PREFIX + entry);
      return null;
    }
    return record;
  }
}

function storedEntries(): string[] {
  const store = storage();
  const keys = Array.from({ length: store?.length ?? 0 }, (_, i) => store!.key(i) ?? '');
  return keys
    .filter((key) => key.startsWith(MODULE_DATA_PREFIX))
    .map((key) => key.slice(MODULE_DATA_PREFIX.length));
}

function write(entry: string, record: StoredRecord): void {
  const text = JSON.stringify(record);
  if (text.length > MODULE_DATA_MAX_CHARS) {
    return;
  }
  try {
    storage()?.setItem(MODULE_DATA_PREFIX + entry, text);
  } catch {
    // full: it stays in memory, the property's content comes first
  }
}

function parseRecord(text: string): StoredRecord | null {
  try {
    const record = JSON.parse(text) as Partial<StoredRecord> | null;
    return typeof record?.stay === 'string' &&
      typeof record.content === 'string' &&
      typeof record.receivedAt === 'number' &&
      record.raw !== undefined
      ? (record as StoredRecord)
      : null;
  } catch {
    return null;
  }
}
