import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal, type Signal } from '@angular/core';
import { GuestService } from '@gxp/api-client';
import { firstValueFrom, timeout } from 'rxjs';

import { DeviceTokenStore } from '../api/device-token.store';
import { LIVE_WAITING, type LiveSource, type LiveState } from '../modules/module-api';
import { GuestDataService } from './guest-data.service';

export const LIVE_INTERVAL_MS = 30_000;
/** While the server has nothing yet (its first fetch may be running). */
export const LIVE_RETRY_MS = 3_000;
export const LIVE_RETRIES = 3;
/** Longer than the content fetch: the server may be asking a third party. */
export const LIVE_TIMEOUT_MS = 10_000;

export interface LiveSession {
  readonly state: Signal<LiveState>;
  /** Ends the polling. */
  close(): void;
}

/**
 * The live data of the section on screen: fetched on opening, then every 30 s.
 * The last answer stays in memory, so that returning to a section shows it at
 * once, unless the section's content has changed since. Nothing here logs.
 */
@Injectable({ providedIn: 'root' })
export class GuestLiveService {
  private readonly api = inject(GuestService);
  private readonly tokenStore = inject(DeviceTokenStore);
  private readonly guestData = inject(GuestDataService);

  private readonly held = new Map<string, { content: string; state: LiveState }>();
  private heldFor: string | null = null;

  /** `content` stands for what the data was asked for: what is held for another is dropped. */
  open(key: string, source: LiveSource, content: string): LiveSession {
    // what one pairing learned is never shown under another
    const token = this.tokenStore.token();
    if (token !== this.heldFor) {
      this.held.clear();
      this.heldFor = token;
    }

    if (this.held.get(key)?.content !== content) {
      this.held.delete(key);
    }
    const state = signal<LiveState>(this.held.get(key)?.state ?? LIVE_WAITING);
    const publish = (next: LiveState) => {
      this.held.set(key, { content, state: next });
      state.set(next);
    };
    const nothing = () => publish({ data: null, receivedAt: Date.now(), failed: false });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    let retries = 0;

    const poll = async () => {
      let delay = LIVE_INTERVAL_MS;
      try {
        const answer = await firstValueFrom(
          this.api.getGuestModuleData(key).pipe(timeout(LIVE_TIMEOUT_MS)),
        );
        if (closed) {
          return;
        }
        const data = source.parse(answer);
        const pending = data !== null && (source.pending?.(data) ?? false);
        if (data === null) {
          publish({ ...state(), failed: true });
        } else if (pending && retries < LIVE_RETRIES) {
          retries += 1;
          delay = LIVE_RETRY_MS;
        } else {
          publish({ data, receivedAt: Date.now(), failed: false });
        }
        if (!pending) {
          retries = 0;
        }
      } catch (error) {
        if (closed) {
          return;
        }
        const status = error instanceof HttpErrorResponse ? error.status : 0;
        if (status === 401) {
          nothing();
          this.held.clear();
          this.guestData.handleUnauthorized();
          return;
        }
        if (status === 404) {
          nothing();
        } else {
          publish({ ...state(), failed: true });
        }
      }
      timer = setTimeout(() => void poll(), delay);
    };

    void poll();

    return {
      state: state.asReadonly(),
      close: () => {
        closed = true;
        clearTimeout(timer);
      },
    };
  }
}
