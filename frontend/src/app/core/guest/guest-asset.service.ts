import {
  DestroyRef,
  Injectable,
  inject,
  signal,
  type Signal,
  type WritableSignal,
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { GuestService } from '@gxp/api-client';
import type { Subscription } from 'rxjs';

/** What images nobody shows any more may take up in memory. */
export const UNUSED_IMAGE_BYTES = 32 * 1024 * 1024;

/** An image on loan: `url` is `null` until it is there, and counts only until `release()`. */
export interface HeldImage {
  readonly url: Signal<string | null>;
  release(): void;
}

interface Entry {
  readonly url: WritableSignal<string | null>;
  /** Asked for with `url()`: stays for good. */
  kept: boolean;
  /** Not yet released. */
  users: number;
  bytes: number;
  request?: Subscription;
  /** The box did not answer, or not properly; it may next time. */
  failed: boolean;
}

/**
 * Every image is fetched with the device token and handed out as an object URL: a
 * bare `<img src="/api/…">` cannot authenticate and must never exist.
 *
 * An id's content never changes, so each is fetched once. What was dropped here
 * comes back from the browser's own bounded cache (the box allows it for a month),
 * also while the box cannot be reached. Object URLs pin their image in memory and
 * the kiosk runs for weeks: the few of the property stay (`url`), those of the
 * modules are lent (`use`) and dropped, the longest unused first, beyond
 * `UNUSED_IMAGE_BYTES`. An image the box does not have stays `null`.
 */
@Injectable({ providedIn: 'root' })
export class GuestAssetService {
  private readonly api = inject(GuestService);

  /** Those released last are at the end. */
  private readonly entries = new Map<number, Entry>();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.clear());
  }

  /** Forgets every image: a revoked device shows nothing it learned before. */
  clear(): void {
    for (const assetId of [...this.entries.keys()]) {
      this.drop(assetId);
    }
  }

  /** For the few images of the property, which stay. */
  url(assetId: number): Signal<string | null> {
    const entry = this.entry(assetId);
    entry.kept = true;
    return entry.url.asReadonly();
  }

  /** For one of many images; give it back when it is no longer shown. */
  use(assetId: number): HeldImage {
    const entry = this.entry(assetId);
    entry.users += 1;
    let held = true;
    return {
      url: entry.url.asReadonly(),
      release: () => {
        if (held) {
          held = false;
          this.release(assetId, entry);
        }
      },
    };
  }

  /** Asks again for what is wanted and could not be fetched. */
  retryFailed(): void {
    for (const [assetId, entry] of this.entries) {
      if (entry.failed) {
        this.fetch(assetId, entry);
      }
    }
  }

  private entry(assetId: number): Entry {
    let entry = this.entries.get(assetId);
    if (!entry) {
      entry = { url: signal(null), kept: false, users: 0, bytes: 0, failed: false };
      this.entries.set(assetId, entry);
      this.fetch(assetId, entry);
    }
    return entry;
  }

  private release(assetId: number, entry: Entry): void {
    entry.users -= 1;
    if (entry.users > 0 || entry.kept || this.entries.get(assetId) !== entry) {
      return;
    }
    if (entry.url() === null) {
      this.drop(assetId);
      return;
    }
    this.entries.delete(assetId);
    this.entries.set(assetId, entry);
    const unused = [...this.entries].filter(([, { users, kept }]) => users === 0 && !kept);
    let bytes = unused.reduce((sum, [, { bytes }]) => sum + bytes, 0);
    for (const [id, { bytes: freed }] of unused) {
      if (bytes <= UNUSED_IMAGE_BYTES) {
        break;
      }
      this.drop(id);
      bytes -= freed;
    }
  }

  private drop(assetId: number): void {
    const entry = this.entries.get(assetId);
    this.entries.delete(assetId);
    entry?.request?.unsubscribe();
    const url = entry?.url() ?? null;
    if (url !== null) {
      entry!.url.set(null);
      URL.revokeObjectURL(url);
    }
  }

  private fetch(assetId: number, entry: Entry): void {
    entry.failed = false;
    entry.request = this.api.getGuestAsset(assetId).subscribe({
      next: (blob) => {
        entry.bytes = blob.size;
        entry.url.set(URL.createObjectURL(blob));
      },
      error: (error: unknown) => {
        entry.failed = !(error instanceof HttpErrorResponse && error.status === 404);
      },
    });
  }
}
