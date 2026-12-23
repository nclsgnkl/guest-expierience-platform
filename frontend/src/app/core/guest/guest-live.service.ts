import { HttpErrorResponse } from '@angular/common/http';
import {
  Injectable,
  computed,
  effect,
  inject,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import { GuestService } from '@gxp/api-client';
import { firstValueFrom, timeout, type Observable } from 'rxjs';

import { DeviceTokenStore } from '../api/device-token.store';
import {
  LIVE_WAITING,
  sameQuery,
  type LiveQuery,
  type LiveSource,
  type LiveState,
} from '../modules/module-api';
import { GuestDataService } from './guest-data.service';
import { ModuleDataStore, widgetKey } from './module-data.store';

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
 * The live data of the section or widgets on screen: fetched on opening, then
 * every 30 s. `ModuleDataStore` keeps the last answer to the basic view (no
 * query), so that they show it at once; it also stands in while the box cannot
 * be reached. Once it can be again, open sessions ask at once. Nothing here logs.
 */
@Injectable({ providedIn: 'root' })
export class GuestLiveService {
  private readonly api = inject(GuestService);
  private readonly tokenStore = inject(DeviceTokenStore);
  private readonly guestData = inject(GuestDataService);
  private readonly store = inject(ModuleDataStore);

  /** The box cannot be reached. */
  readonly offline = computed(() => this.guestData.connection() !== 'ONLINE');
  /** Changes with the stay: what a guest chose belongs to it as well. */
  readonly epoch = this.store.epoch;

  /** What each open session does when the stay or the connection changes. */
  private readonly sessions = new Set<(epoch: number, offline: boolean) => void>();

  constructor() {
    effect(() => {
      const epoch = this.epoch();
      const offline = this.offline();
      untracked(() => this.sessions.forEach((follow) => follow(epoch, offline)));
    });
  }

  /** `content` stands for what the data was asked for: what is held for another is not used. */
  open(key: string, source: LiveSource, content: string, query: LiveQuery = {}): LiveSession {
    return this.start(key, source, content, query, (query) => {
      const filter = Object.entries(query).map(([name, value]) => `${name}:${value}`);
      return this.api.getGuestModuleData(key, filter.length ? filter : undefined);
    });
  }

  /** The same for a widget of the module `key`; it has only the basic view. */
  openWidget(key: string, widget: string, source: LiveSource, content: string): LiveSession {
    return this.start(widgetKey(key, widget), source, content, {}, () =>
      this.api.getGuestWidgetData(key, widget),
    );
  }

  private start(
    key: string,
    source: LiveSource,
    content: string,
    query: LiveQuery,
    request: (query: LiveQuery) => Observable<unknown>,
  ): LiveSession {
    const held = (): LiveState | null => {
      const kept = this.store.get(key, content, source);
      return kept && { ...kept, failed: false };
    };

    let epoch = untracked(this.epoch);
    let wasOffline = untracked(this.offline);
    const current = signal({ epoch, live: held() ?? LIVE_WAITING });
    // checked on reading, so that nothing of an earlier stay is ever handed out
    const state = computed<LiveState>(() => {
      const { epoch, live } = current();
      const shown = epoch === this.epoch() ? live : LIVE_WAITING;
      return this.offline() ? { ...shown, offline: true } : shown;
    });
    const publish = (live: LiveState) => current.set({ epoch, live });
    const shown = () => untracked(current).live;

    let wanted = query;
    /** Counts the requests: an answer to an earlier one is dropped. */
    let asked = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;

    const narrowedTo = (query: LiveQuery = {}) => (sameQuery(query) ? {} : { query });

    /** The basic view, wanted again without the box, is what is held. */
    const fallBack = () => {
      if (untracked(this.offline) && sameQuery(wanted) && !sameQuery(shown().query)) {
        const basic = held();
        if (basic) {
          publish(basic);
        }
      }
    };

    /** What is shown stays; a wait for the server ends. */
    const failure = () => {
      const { data, receivedAt, query } = shown();
      publish({ data, receivedAt, failed: true, ...narrowedTo(query) });
      fallBack();
    };

    const answered = (query: LiveQuery, raw: unknown): number => {
      const data = source.parse(raw);
      if (data === null) {
        failure();
        return LIVE_INTERVAL_MS;
      }
      const receivedAt = Date.now();
      const pending = source.pending?.(data) === true;
      publish({
        data,
        receivedAt,
        failed: false,
        ...(pending && { pending }),
        ...narrowedTo(query),
      });
      if (sameQuery(query)) {
        if (source.ready?.(data) ?? !pending) {
          this.store.put(key, epoch, { content, data, raw, receivedAt });
        } else if (!pending) {
          this.store.drop(key); // the box says there is nothing to show any more
        }
      }
      return pending ? LIVE_RETRY_MS : LIVE_INTERVAL_MS;
    };

    const poll = async () => {
      const mine = asked;
      const query = wanted;
      const late = () => closed || mine !== asked || epoch !== untracked(this.epoch);
      // unpaired, the stay over or the content changed: this session is about to be closed
      if (this.tokenStore.token() === null || !this.store.admits(key, content)) {
        return;
      }
      let delay = LIVE_INTERVAL_MS;
      try {
        const raw = await firstValueFrom(request(query).pipe(timeout(LIVE_TIMEOUT_MS)));
        if (late()) {
          return;
        }
        delay = answered(query, raw);
        if (untracked(this.offline)) {
          void this.guestData.refresh(); // the box is back
        }
      } catch (error) {
        if (late()) {
          return;
        }
        const status = error instanceof HttpErrorResponse ? error.status : 0;
        if (status === 401) {
          this.guestData.handleUnauthorized();
          return;
        }
        if (status === 404) {
          this.store.drop(key);
          publish({ data: null, receivedAt: Date.now(), failed: false, ...narrowedTo(query) });
        } else {
          // is it only the module, or the box?
          const checked = this.guestData.refresh();
          if (!sameQuery(shown().query, query)) {
            // a choice without an answer: that decides what happens to it
            await checked;
            if (late()) {
              return;
            }
          }
          failure();
        }
      }
      timer = setTimeout(() => void poll(), delay);
    };

    const ask = () => {
      asked += 1;
      clearTimeout(timer);
      void poll();
    };

    const follow = (nextEpoch: number, offline: boolean) => {
      const back = wasOffline && !offline;
      wasOffline = offline;
      if (nextEpoch !== epoch) {
        epoch = nextEpoch;
        wanted = {};
        publish(LIVE_WAITING);
        ask();
      } else if (back) {
        ask();
      } else {
        fallBack();
      }
    };
    this.sessions.add(follow);

    void poll();

    return {
      state,
      narrow: (next) => {
        if (closed || sameQuery(next, wanted)) {
          return;
        }
        wanted = next;
        fallBack();
        // a failure of the query before says nothing about this one
        if (shown().failed && !sameQuery(shown().query, next)) {
          publish({ ...shown(), failed: false });
        }
        ask();
      },
      close: () => {
        closed = true;
        clearTimeout(timer);
        this.sessions.delete(follow);
      },
    };
  }
}
