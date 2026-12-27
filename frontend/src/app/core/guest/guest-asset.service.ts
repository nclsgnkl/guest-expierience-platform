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
import { switchMap, type Subscription } from 'rxjs';

/** What images nobody shows any more may take up in memory. */
export const UNUSED_IMAGE_BYTES = 32 * 1024 * 1024;

/** The height of a small image, in pixels. */
const SMALL = 256;

/** For lists: decoded, a hundred images of full size take hundreds of megabytes. */
async function shrunk(image: Blob): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(image, {
      resizeHeight: SMALL,
      resizeQuality: 'medium',
    });
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    canvas.getContext('bitmaprenderer')!.transferFromImageBitmap(bitmap);
    return await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 });
  } catch {
    return image;
  }
}

/** An image on loan: `url` is `null` until it is there, and counts only until `release()`. */
export interface HeldImage {
  readonly url: Signal<string | null>;
  release(): void;
}

interface Entry {
  readonly assetId: number;
  readonly small: boolean;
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

const keyOf = ({ assetId, small }: Pick<Entry, 'assetId' | 'small'>) =>
  `${assetId}${small ? ' small' : ''}`;

/**
 * Every image is fetched with the device token and handed out as an object URL: a
 * bare `<img src="/api/…">` cannot authenticate and must never exist.
 *
 * An id's content never changes while the device is paired, so each is fetched once.
 * What was dropped here comes back from the browser's own bounded cache (the box
 * allows it for a month), also while the box cannot be reached. Object URLs pin
 * their image in memory and the kiosk runs for weeks: the few of the property stay
 * (`url`), those of the modules are lent (`use`) and dropped, the longest unused
 * first, beyond `UNUSED_IMAGE_BYTES`. An image the box does not have stays `null`.
 */
@Injectable({ providedIn: 'root' })
export class GuestAssetService {
  private readonly api = inject(GuestService);

  /** Those released last are at the end. */
  private readonly entries = new Map<string, Entry>();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.clear());
  }

  /** Forgets every image: a revoked device shows nothing it learned before. */
  clear(): void {
    for (const key of [...this.entries.keys()]) {
      this.drop(key);
    }
  }

  /** For the few images of the property, which stay. */
  url(assetId: number): Signal<string | null> {
    const entry = this.entry(assetId, false);
    entry.kept = true;
    return entry.url.asReadonly();
  }

  /** For one of many images, `small` in a list; give it back when it is no longer shown. */
  use(assetId: number, small = false): HeldImage {
    const entry = this.entry(assetId, small);
    entry.users += 1;
    let held = true;
    return {
      url: entry.url.asReadonly(),
      release: () => {
        if (held) {
          held = false;
          this.release(entry);
        }
      },
    };
  }

  /** Asks again for what is wanted and could not be fetched. */
  retryFailed(): void {
    for (const entry of this.entries.values()) {
      if (entry.failed) {
        this.fetch(entry);
      }
    }
  }

  private entry(assetId: number, small: boolean): Entry {
    const key = keyOf({ assetId, small });
    let entry = this.entries.get(key);
    if (!entry) {
      entry = {
        assetId,
        small,
        url: signal(null),
        kept: false,
        users: 0,
        bytes: 0,
        failed: false,
      };
      this.entries.set(key, entry);
      this.fetch(entry);
    }
    return entry;
  }

  private release(entry: Entry): void {
    const key = keyOf(entry);
    entry.users -= 1;
    if (entry.users > 0 || entry.kept || this.entries.get(key) !== entry) {
      return;
    }
    if (entry.url() === null) {
      this.drop(key);
      return;
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    const unused = [...this.entries].filter(([, { users, kept }]) => users === 0 && !kept);
    let bytes = unused.reduce((sum, [, { bytes }]) => sum + bytes, 0);
    for (const [other, { bytes: freed }] of unused) {
      if (bytes <= UNUSED_IMAGE_BYTES) {
        break;
      }
      this.drop(other);
      bytes -= freed;
    }
  }

  private drop(key: string): void {
    const entry = this.entries.get(key);
    this.entries.delete(key);
    entry?.request?.unsubscribe();
    const url = entry?.url() ?? null;
    if (url !== null) {
      entry!.url.set(null);
      URL.revokeObjectURL(url);
    }
  }

  private fetch(entry: Entry): void {
    entry.failed = false;
    const image = this.api.getGuestAsset(entry.assetId);
    entry.request = (entry.small ? image.pipe(switchMap(shrunk)) : image).subscribe({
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
