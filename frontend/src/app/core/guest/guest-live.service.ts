import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal, type Signal } from '@angular/core';
import { GuestService } from '@gxp/api-client';
import { firstValueFrom, timeout } from 'rxjs';

import { DeviceTokenStore } from '../api/device-token.store';
import {
  LIVE_WAITING,
  sameQuery,
  type LiveQuery,
  type LiveSource,
  type LiveState,
} from '../modules/module-api';
import { GuestDataService } from './guest-data.service';

export const LIVE_INTERVAL_MS = 30_000;
/** While the server is still getting the data. */
export const LIVE_RETRY_MS = 5_000;
/** Longer than the content fetch: the server may be asking a third party. */
export const LIVE_TIMEOUT_MS = 10_000;

export interface LiveSession {
  readonly state: Signal<LiveState>;
  /** Asks at once with this query, and with it from then on. */
  narrow(query: LiveQuery): void;
  /** Ends the polling. */
  close(): void;
}

/**
 * The live data of the section on screen: fetched on opening, then every 30 s.
 * The last answer stays in memory, so that returning to a section shows it at
 * once, unless the section's content has changed since; a narrowed one is not
 * kept. Nothing here logs.
 */
@Injectable({ providedIn: 'root' })
export class GuestLiveService {
  private readonly api = inject(GuestService);
  private readonly tokenStore = inject(DeviceTokenStore);
  private readonly guestData = inject(GuestDataService);

  private readonly held = new Map<string, { content: string; state: LiveState }>();
  private heldFor: string | null = null;

  /** `content` stands for what the data was asked for: what is held for another is dropped. */
  open(key: string, source: LiveSource, content: string, query: LiveQuery = {}): LiveSession {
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
      if (sameQuery(next.query)) {
        this.held.set(key, { content, state: next });
      }
      state.set(next);
    };
    let wanted = query;
    /** Counts the queries: an answer to an earlier one is dropped. */
    let asked = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;

    const narrowedTo = (query: LiveQuery = {}) => (sameQuery(query) ? {} : { query });
    const nothing = () =>
      publish({ data: null, receivedAt: Date.now(), failed: false, ...narrowedTo(wanted) });

    /** What is shown stays; a wait for the server ends. */
    const failure = () => {
      const { data, receivedAt, query } = state();
      publish({ data, receivedAt, failed: true, ...narrowedTo(query) });
    };

    const poll = async () => {
      const mine = asked;
      const query = wanted;
      let delay = LIVE_INTERVAL_MS;
      try {
        const filter = Object.entries(query).map(([name, value]) => `${name}:${value}`);
        const answer = await firstValueFrom(
          this.api
            .getGuestModuleData(key, filter.length ? filter : undefined)
            .pipe(timeout(LIVE_TIMEOUT_MS)),
        );
        if (closed || mine !== asked) {
          return;
        }
        const data = source.parse(answer);
        if (data === null) {
          failure();
        } else {
          const pending = source.pending?.(data) === true;
          publish({
            data,
            receivedAt: Date.now(),
            failed: false,
            ...(pending && { pending }),
            ...narrowedTo(query),
          });
          if (pending) {
            delay = LIVE_RETRY_MS;
          }
        }
      } catch (error) {
        if (closed || mine !== asked) {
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
          failure();
        }
      }
      timer = setTimeout(() => void poll(), delay);
    };

    void poll();

    return {
      state: state.asReadonly(),
      narrow: (next) => {
        if (closed || sameQuery(next, wanted)) {
          return;
        }
        wanted = next;
        asked += 1;
        clearTimeout(timer);
        // a failure of the query before says nothing about this one
        if (state().failed && !sameQuery(state().query, next)) {
          state.set({ ...state(), failed: false });
        }
        void poll();
      },
      close: () => {
        closed = true;
        clearTimeout(timer);
      },
    };
  }
}
