import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { GuestService, OccupancyState, type GuestContent } from '@gxp/api-client';
import { firstValueFrom, timeout } from 'rxjs';

import { DeviceTokenStore } from '../api/device-token.store';
import type { PropertyConfig } from '../content/property.model';
import type { StoredPreferences } from '../preferences/preference-gateway';
import { inPreview, tellManager } from '../preview/preview';
import { GUEST_MODULES } from '../modules/module-api';
import { storage } from './browser-storage';
import { GuestAssetService } from './guest-asset.service';
import { mapGuestContent, mapStoredPreferences } from './guest-content.mapper';
import { ModuleDataStore, contentKey, widgetContentKey, widgetKey } from './module-data.store';

/**
 * Owns ALL wire I/O for guest content: the bootstrap fetch, the ETag
 * revalidation loop, the last-known-good cache and the connection state
 * machine. `PropertyContentService` reads `config()` — components never see
 * this service.
 *
 * State machine (pinned):
 *
 *   ONLINE        rendering live data; revalidate the content resource every
 *                 30 s with If-None-Match; 304 = no-op
 *   STALE         a poll failed; keep rendering what is held, show the
 *                 discreet staleness pill, keep polling at 30 s
 *   DISCONNECTED  nothing to render (no payload, no usable cache); retry
 *                 with 5→30 s doubling backoff — the connection screen
 *
 *   401 anywhere → token + cache wiped → the pairing guard routes
 *   VACANT → the server's one authoritative answer simply carries no
 *            stay-derived half (no `home`, no guest name, no preference), so
 *            data-sparing on the client is a consequence of adopting it
 *   stay over while the backend cannot be reached → what is held is cut down
 *            to that same vacant answer, until the backend answers again
 *
 * Zoneless-safe by construction: every state change is a signal write; the
 * timers are plain `setTimeout`s torn down via `DestroyRef` (the
 * `ClockService` pattern).
 *
 * Nothing here logs: payloads are property
 * content, the token is a credential; neither may reach a console.
 */
export type ConnectionState = 'ONLINE' | 'STALE' | 'DISCONNECTED';

export const CONTENT_CACHE_KEY = 'gxp.cache.content';

/**
 * The pre-consolidation cache keys (guest-payload-consolidation). Their
 * records are a different shape and every kiosk in the field still holds
 * them, so they are evicted once, where this service first touches storage.
 * Deletable in a later release.
 */
const LEGACY_CACHE_KEYS = ['gxp.cache.session', 'gxp.cache.home'] as const;

/** Bootstrap/poll fetch bound (pinned 4 s). */
export const FETCH_TIMEOUT_MS = 4_000;
/** Steady-state revalidation cadence (pinned 30 s — the ETags' purpose). */
export const POLL_INTERVAL_MS = 30_000;
/** DISCONNECTED retry backoff: 5 s doubling to a 30 s ceiling (pinned). */
export const RETRY_BACKOFF_MS = [5_000, 10_000, 20_000, 30_000] as const;

/**
 * A clock this far behind the last contact is not to be trusted (no battery:
 * after a power cut it starts at the time saved last, at most about an hour old).
 */
export const CLOCK_BEHIND_MS = 2 * 60 * 60_000;

/**
 * Tells stays apart; `null` without a guest. It stays the same when the stay is
 * extended, renamed or moved to another room.
 */
export function stayOf(content: GuestContent | null): string | null {
  return content?.occupancy === OccupancyState.Occupied ? (content.stayKey ?? null) : null;
}

interface CacheRecord<T> {
  payload: T;
  etag: string | null;
  storedAt: number; // epoch ms — feeds the staleness pill
}

@Injectable({ providedIn: 'root' })
export class GuestDataService {
  private readonly api = inject(GuestService);
  private readonly tokenStore = inject(DeviceTokenStore);
  private readonly assets = inject(GuestAssetService);
  private readonly modules = inject(GUEST_MODULES);
  private readonly moduleData = inject(ModuleDataStore);
  private readonly destroyRef = inject(DestroyRef);

  private readonly _connection = signal<ConnectionState>('DISCONNECTED');
  private readonly _occupancy = signal<OccupancyState | null>(null);
  private readonly _config = signal<PropertyConfig | null>(null);
  private readonly _payload = signal<GuestContent | null>(null);
  /** Non-null while rendering cached/held data the backend has not confirmed. */
  private readonly _staleSince = signal<number | null>(null);

  readonly connection = this._connection.asReadonly();
  readonly occupancy = this._occupancy.asReadonly();
  readonly config = this._config.asReadonly();
  readonly payload = this._payload.asReadonly();
  readonly staleSince = this._staleSince.asReadonly();

  private etag: string | null = null;
  private lastGoodAt: number | null = null;
  private retryStep = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The request under way, and the pairing it belongs to. */
  private running: { token: string; done: Promise<void> } | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => this.stopTimer());
    for (const key of LEGACY_CACHE_KEYS) {
      storage()?.removeItem(key);
    }
  }

  /** The stay's raw preference override — `HttpPreferenceGateway.load()`'s source. */
  preferenceOverride(): StoredPreferences | null {
    const content = this._payload();
    return content ? mapStoredPreferences(content) : null;
  }

  /**
   * The bootstrap fetch: resolves — never rejects — once
   * the kiosk knows what to render (live payload, cache, or the honest
   * DISCONNECTED state). Called from the app initializer and again after a
   * pairing claim.
   */
  bootstrap(): Promise<void> {
    if (this.tokenStore.token() === null) {
      // unpaired — the pairing guard owns this state, and nothing is left to show
      storage()?.removeItem(CONTENT_CACHE_KEY);
      this.moduleData.clear();
      return Promise.resolve();
    }
    return this.single(async (token) => {
      try {
        const result = await this.fetchContent();
        if (this.tokenStore.token() !== token) {
          return;
        }
        this.adopt(result.payload, result.etag);
        this.schedule(POLL_INTERVAL_MS);
      } catch (error) {
        if (this.tokenStore.token() !== token) {
          return;
        }
        if (isStatus(error, 401)) {
          this.handleUnauthorized();
          return;
        }
        if (this.adoptCache()) {
          this._connection.set('STALE');
          this.schedule(POLL_INTERVAL_MS);
        } else {
          this._connection.set('DISCONNECTED');
          this.scheduleRetry();
        }
      }
    });
  }

  /**
   * The 401 wipe: token and cache cleared FIRST, then every signal
   * and every fetched image — a revoked device renders nothing it learned
   * before. Also called by `HttpPreferenceGateway` when a preference write
   * meets a 401. The preview has nothing to pair again: there it is the manager
   * app that covers the screen.
   */
  handleUnauthorized(): void {
    this.stopTimer();
    if (inPreview()) {
      tellManager({ gxpPreview: 'ended' });
      return;
    }
    this.tokenStore.clear();
    storage()?.removeItem(CONTENT_CACHE_KEY);
    this.moduleData.clear();
    // The bytes, too: object URLs pin the old property's logo/artwork and the
    // per-id memo would re-serve them after a re-pair (review 🟡-2).
    this.assets.clear();
    this.etag = null;
    this.lastGoodAt = null;
    this._config.set(null);
    this._payload.set(null);
    this._occupancy.set(null);
    this._staleSince.set(null);
    this._connection.set('DISCONNECTED');
  }

  /**
   * Asks the backend for the content now instead of at the next tick; one that
   * is under way answers for this one too. Resolves, never rejects, once
   * `connection` says whether it could be reached.
   */
  refresh(): Promise<void> {
    return this.single(async (token) => {
      try {
        const result = await this.fetchContent(this.etag);
        if (this.tokenStore.token() !== token) {
          return; // unpaired meanwhile: a late answer brings nothing back
        }
        const content = result.notModified ? this._payload() : result.payload;
        if (content === null) {
          throw new Error('no content held'); // → catch: STALE/DISCONNECTED path
        }
        const etag = result.notModified ? this.etag : result.etag;
        this.adopt(content, etag, !result.notModified);
      } catch (error) {
        if (this.tokenStore.token() !== token) {
          return;
        }
        if (isStatus(error, 401)) {
          this.handleUnauthorized();
          return;
        }
        const held = this._payload();
        if (held !== null) {
          // Keep rendering what is held — discreet hint, keep polling.
          this.lastGoodAt ??= Date.now();
          if (stayIsOver(held, this.lastGoodAt)) {
            this.endStay(held, this.lastGoodAt);
          }
          this._connection.set('STALE');
          this._staleSince.set(this.lastGoodAt);
        } else {
          this._connection.set('DISCONNECTED');
          this.scheduleRetry();
          return;
        }
      }
      this.schedule(POLL_INTERVAL_MS);
    });
  }

  /** The same, with an answer from after this call: one under way may be older. */
  async refreshAnew(): Promise<void> {
    await this.running?.done;
    return this.refresh();
  }

  /* ------------------------------------------------------------------ */

  /**
   * Adopts a confirmed server state: maps (a mapping failure throws to the
   * caller and counts as a failed fetch), writes signals + cache, and
   * resets the machine to ONLINE. Cache is written only AFTER mapping
   * succeeded — a payload the mapper rejects must not poison the cache.
   */
  private adopt(content: GuestContent, etag: string | null, changed = true): void {
    if (changed) {
      this.show(content); // may throw — caller handles
    }
    this.etag = etag;
    this.lastGoodAt = Date.now();
    this.writeCache({ payload: content, etag, storedAt: this.lastGoodAt });
    this.retryStep = 0;
    this._connection.set('ONLINE');
    this._staleSince.set(null);
    this.assets.retryFailed();
  }

  /** Puts mapped content on screen; first goes the module data it does not vouch for. */
  private show(content: GuestContent): void {
    const config = mapGuestContent(content, this.modules);
    this.moduleData.admit(stayOf(content), this.liveEntries(config));
    this._config.set(config);
    this._payload.set(content);
    this._occupancy.set(content.occupancy);
  }

  /** The sections and chosen widgets that have live data, with the content it belongs to. */
  private liveEntries({ menuItems, home }: PropertyConfig): ReadonlyMap<string, string> {
    const entries = new Map<string, string>();
    for (const item of menuItems) {
      const definition = this.modules.find((module) => module.key === item.id);
      if (item.module === null || definition === undefined) {
        continue;
      }
      if (definition.live) {
        entries.set(item.id, contentKey(item.module));
      }
      for (const { module, widget, settingsVersion } of home?.widgets ?? []) {
        if (module === item.id && definition.widgets?.[widget]?.live) {
          entries.set(widgetKey(module, widget), widgetContentKey(item.module, settingsVersion));
        }
      }
    }
    return entries;
  }

  /** Last-known-good: render the cache, or report there is none. */
  private adoptCache(): boolean {
    const record = readCache<GuestContent>(CONTENT_CACHE_KEY);
    if (record === null) {
      this.moduleData.clear();
      return false;
    }
    try {
      if (stayIsOver(record.payload, record.storedAt)) {
        this.endStay(record.payload, record.storedAt);
      } else {
        this.show(record.payload);
        this.etag = record.etag;
      }
      this.lastGoodAt = record.storedAt;
      this._staleSince.set(record.storedAt);
      return true;
    } catch {
      // A cache the mapper rejects is no cache at all.
      storage()?.removeItem(CONTENT_CACHE_KEY);
      this.moduleData.clear();
      return false;
    }
  }

  /** The stay ended and the backend cannot say so. */
  private endStay(content: GuestContent, storedAt: number): void {
    const vacant = withoutStay(content);
    this.show(vacant);
    // the next answer has to come in full
    this.etag = null;
    this.writeCache({ payload: vacant, etag: null, storedAt });
  }

  /** The property's content comes before module data; better none than an outdated one. */
  private writeCache(record: CacheRecord<GuestContent>): void {
    const text = JSON.stringify(record);
    const write = () => {
      try {
        storage()?.setItem(CONTENT_CACHE_KEY, text);
        return true;
      } catch {
        return false;
      }
    };
    if (write()) {
      return;
    }
    this.moduleData.dropStored();
    if (!write()) {
      // the old one may be of the guest before
      storage()?.removeItem(CONTENT_CACHE_KEY);
    }
  }

  private async fetchContent(): Promise<{ payload: GuestContent; etag: string | null; notModified: false }>;
  private async fetchContent(
    etag: string | null,
  ): Promise<
    | { payload: GuestContent; etag: string | null; notModified: false }
    | { notModified: true }
  >;
  private async fetchContent(etag: string | null = null) {
    try {
      const response = await firstValueFrom(
        this.api
          .getGuestContent(etag ?? undefined, 'response')
          .pipe(timeout(FETCH_TIMEOUT_MS)),
      );
      return {
        payload: response.body as GuestContent,
        etag: response.headers.get('etag'),
        notModified: false as const,
      };
    } catch (error) {
      if (etag !== null && isStatus(error, 304)) {
        return { notModified: true as const };
      }
      throw error;
    }
  }

  /** Never two requests at once for the same pairing. */
  private single(work: (token: string) => Promise<void>): Promise<void> {
    const token = this.tokenStore.token();
    if (token === null) {
      return Promise.resolve();
    }
    if (this.running?.token === token) {
      return this.running.done;
    }
    this.stopTimer();
    const done = work(token).finally(() => {
      if (this.running?.done === done) {
        this.running = null;
      }
    });
    this.running = { token, done };
    return done;
  }

  private schedule(delay: number): void {
    this.stopTimer();
    this.timer = setTimeout(() => void this.refresh(), delay);
  }

  private scheduleRetry(): void {
    const delay = RETRY_BACKOFF_MS[Math.min(this.retryStep, RETRY_BACKOFF_MS.length - 1)]!;
    this.retryStep += 1;
    this.schedule(delay);
  }

  private stopTimer(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }
}

/* ---------------------------------------------------------------------- */

function isStatus(error: unknown, status: number): boolean {
  return error instanceof HttpErrorResponse && error.status === status;
}

/**
 * Whether the check-out has passed, as far as this device can tell. An unknown
 * end, a stay that cannot be told from the next one (a cache from before there
 * was `stayKey`) or a clock that cannot be right counts as over: better the
 * standby screen than the guest before.
 */
function stayIsOver(content: GuestContent, lastContact: number): boolean {
  if (content.occupancy !== OccupancyState.Occupied) {
    return false;
  }
  const end = Date.parse(content.stayEndsAt ?? '');
  const now = Date.now();
  return stayOf(content) === null || Number.isNaN(end) || now < lastContact - CLOCK_BEHIND_MS || Math.max(now, lastContact) >= end;
}

/** What the backend would serve for the vacant room; a list, so that nothing new slips through. */
function withoutStay({ property, room, settings, menu, standby }: GuestContent): GuestContent {
  return {
    property,
    room,
    occupancy: OccupancyState.Vacant,
    settings,
    menu: {
      settingsEntry: menu.settingsEntry,
      items: menu.items.map(({ key, label, icon, route, sortIndex }) => ({
        key,
        label,
        icon,
        route,
        sortIndex,
      })),
    },
    standby,
  };
}

function readCache<T>(key: string): CacheRecord<T> | null {
  const raw = storage()?.getItem(key);
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<CacheRecord<T>>;
    if (typeof parsed !== 'object' || parsed === null || parsed.payload === undefined) {
      return null;
    }
    return {
      payload: parsed.payload,
      etag: typeof parsed.etag === 'string' ? parsed.etag : null,
      storedAt: typeof parsed.storedAt === 'number' ? parsed.storedAt : Date.now(),
    };
  } catch {
    return null;
  }
}
