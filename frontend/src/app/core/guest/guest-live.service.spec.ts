import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DeviceTokenStore } from '../api/device-token.store';
import { provideGuestApi } from '../api/provide-guest-api';
import { type LiveSource } from '../modules/module-api';
import { GuestDataService, type ConnectionState } from './guest-data.service';
import {
  GuestLiveService,
  LIVE_INTERVAL_MS,
  LIVE_RETRY_MS,
  LIVE_TIMEOUT_MS,
} from './guest-live.service';
import { ModuleDataStore } from './module-data.store';

const URL = '/api/guest/modules/transit/data';

/** Readable when it has a `value`; `pending` while that is empty. */
const SOURCE: LiveSource<{ value: string }> = {
  parse: (data) =>
    typeof (data as { value?: unknown }).value === 'string' ? (data as { value: string }) : null,
  pending: (data) => data.value === '',
};

describe('GuestLiveService', () => {
  const handleUnauthorized = vi.fn(() => store.clear());
  const connection = signal<ConnectionState>('ONLINE');
  /** The content request a failure brings about; `boxUp` is what it finds out. */
  const refresh = vi.fn(async () => connection.set(boxUp ? 'ONLINE' : 'STALE'));
  let boxUp: boolean;
  let store: ModuleDataStore;
  let service: GuestLiveService;
  let http: HttpTestingController;
  let tokens: DeviceTokenStore;

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    handleUnauthorized.mockClear();
    refresh.mockClear();
    boxUp = true;
    connection.set('ONLINE');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideGuestApi(),
        provideHttpClientTesting(),
        { provide: GuestDataService, useValue: { handleUnauthorized, connection, refresh } },
      ],
    });
    tokens = TestBed.inject(DeviceTokenStore);
    tokens.set('token-a');
    store = TestBed.inject(ModuleDataStore);
    admit('stop-a');
    service = TestBed.inject(GuestLiveService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.useRealTimers();
    tokens.clear();
  });

  const admit = (content: string, stay = 'anna') =>
    store.admit(stay, new Map([['transit', content]]));
  const open = (content = 'stop-a') => service.open('transit', SOURCE, content);

  async function answer(body: object) {
    http.expectOne(URL).flush(body);
    await vi.advanceTimersByTimeAsync(0);
  }

  async function fail(status: number) {
    http.expectOne(URL).flush({}, { status, statusText: 'x' });
    await vi.advanceTimersByTimeAsync(0);
  }

  const next = () => vi.advanceTimersByTimeAsync(LIVE_INTERVAL_MS);

  it('asks on opening, then every 30 s, and stops when closed', async () => {
    const session = open();
    expect(session.state()).toEqual({ data: null, receivedAt: null, failed: false });
    await answer({ value: 'one' });
    expect(session.state().data).toEqual({ value: 'one' });
    expect(session.state().receivedAt).toBe(Date.now());

    await vi.advanceTimersByTimeAsync(LIVE_INTERVAL_MS - 1);
    http.expectNone(URL);
    await vi.advanceTimersByTimeAsync(1);
    await answer({ value: 'two' });
    expect(session.state().data).toEqual({ value: 'two' });

    session.close();
    await next();
    http.expectNone(URL);
  });

  it('asks for a widget at its own address and never for the section', async () => {
    const url = '/api/guest/widgets/transit/next/data';
    store.admit('anna', new Map([['transit/next', 'stop-a']]));
    const session = service.openWidget('transit', 'next', SOURCE, 'stop-a');
    http.expectOne(url).flush({ value: 'one' });
    await vi.advanceTimersByTimeAsync(0);
    expect(session.state().data).toEqual({ value: 'one' });

    await next();
    http.expectOne(url).flush({}, { status: 404, statusText: 'x' });
    await vi.advanceTimersByTimeAsync(0);
    expect(session.state().data).toBeNull();
    http.verify();
    session.close();
  });

  it('keeps the last answer through a 503, a lost network, a timeout and nonsense', async () => {
    const session = open();
    await answer({ value: 'one' });
    const held = session.state();

    await next();
    await fail(503);
    expect(session.state()).toEqual({ ...held, failed: true });

    await next();
    http.expectOne(URL).error(new ProgressEvent('error'));
    await vi.advanceTimersByTimeAsync(0);
    expect(session.state().data).toEqual({ value: 'one' });

    await next();
    http.expectOne(URL);
    await vi.advanceTimersByTimeAsync(LIVE_TIMEOUT_MS);
    expect(session.state().failed).toBe(true);

    await next();
    await answer({ other: true });
    expect(session.state()).toEqual({ ...held, failed: true });

    await next();
    await answer({ value: 'back' });
    expect(session.state().failed).toBe(false);
    session.close();
  });

  it('drops what it holds on a 404', async () => {
    const session = open();
    await answer({ value: 'one' });

    await next();
    await fail(404);

    expect(session.state().data).toBeNull();
    expect(session.state().receivedAt).not.toBeNull();
    session.close();
    expect(open().state().data).toBeNull();
  });

  it('on a 401 drops everything, hands over to the unpairing and asks no more', async () => {
    const session = open();
    await answer({ value: 'one' });

    await next();
    await fail(401);

    expect(session.state().data).toBeNull();
    expect(handleUnauthorized).toHaveBeenCalledOnce();
    await next();
    http.expectNone(URL);
    expect(open().state().data).toBeNull();
  });

  it('shows the last answer at once on reopening', async () => {
    const first = open();
    await answer({ value: 'one' });
    first.close();

    const again = open();
    expect(again.state().data).toEqual({ value: 'one' });
    await answer({ value: 'two' });
    again.close();
  });

  it('drops the last answer once the content has changed', async () => {
    const first = open('stop-a');
    await answer({ value: 'one' });
    first.close();

    admit('stop-b');
    const other = open('stop-b');
    expect(other.state().data).toBeNull();
    await fail(503);
    expect(other.state()).toEqual({ data: null, receivedAt: null, failed: true });
    other.close();
  });

  it('keeps asking shortly for as long as the server is still getting the data', async () => {
    const session = open();

    // far longer than the server takes for an ordinary answer
    for (let i = 0; i < 100; i++) {
      await answer({ value: '' });
      expect(session.state()).toMatchObject({ data: { value: '' }, pending: true });
      await vi.advanceTimersByTimeAsync(LIVE_RETRY_MS);
    }
    await answer({ value: 'one' });
    expect(session.state().data).toEqual({ value: 'one' });
    expect(session.state().pending).toBeUndefined();

    await vi.advanceTimersByTimeAsync(LIVE_RETRY_MS);
    http.expectNone(URL);
    session.close();
  });

  it('passes on what already is there while the server gets the rest, for its query', async () => {
    const source: LiveSource = { parse: (data) => data, pending: () => true };
    const session = service.open('transit', source, 'stop-a');
    await answer({ value: 'one' });

    session.narrow({ to: 'b' });
    http.expectOne(`${URL}?filter=to%3Ab`).flush({ value: 'part' });
    await vi.advanceTimersByTimeAsync(0);

    expect(session.state()).toMatchObject({
      data: { value: 'part' },
      query: { to: 'b' },
      pending: true,
    });
    session.close();
  });

  it('keeps a usable answer while the box gets new data, but not once it has none', async () => {
    const source: LiveSource<{ value: string }> = {
      ...SOURCE,
      pending: (data) => data.value === '',
      ready: (data) => data.value === 'usable',
    };
    const reopened = async (value: string) => {
      const session = service.open('transit', source, 'stop-a');
      await answer({ value });
      session.close();
      const again = service.open('transit', source, 'stop-a');
      const { data } = again.state();
      again.close();
      http.expectOne(URL);
      return data;
    };

    expect(await reopened('usable')).toEqual({ value: 'usable' });
    expect(await reopened('')).toEqual({ value: 'usable' });
    expect(await reopened('nothing')).toBeNull();
  });

  it('gives up the wait when a request fails, and takes it up again', async () => {
    const session = open();
    await answer({ value: '' });

    await vi.advanceTimersByTimeAsync(LIVE_RETRY_MS);
    await fail(503);
    expect(session.state()).toMatchObject({ data: { value: '' }, failed: true });
    expect(session.state().pending).toBeUndefined();

    await next();
    await answer({ value: '' });
    expect(session.state()).toMatchObject({ failed: false, pending: true });
    session.close();
  });

  it('asks at once for a narrowed one, drops the late answer to the old, and keeps none', async () => {
    const session = open();
    const earlier = http.expectOne(URL);

    session.narrow({ to: 'a:1', from: '2026-12-24T08:00' });
    const narrowed = `${URL}?filter=to%3Aa%3A1&filter=from%3A2026-12-24T08%3A00`;
    const request = http.expectOne(narrowed);
    earlier.flush({ value: 'too late' });
    request.flush({ value: 'narrow' });
    await vi.advanceTimersByTimeAsync(0);
    expect(session.state()).toMatchObject({
      data: { value: 'narrow' },
      query: { to: 'a:1', from: '2026-12-24T08:00' },
    });

    await next();
    http.expectOne(narrowed).flush({}, { status: 503, statusText: 'x' });
    await vi.advanceTimersByTimeAsync(0);
    expect(session.state().failed).toBe(true);

    // back to all of it: the failure was not this query's
    session.narrow({});
    expect(session.state().failed).toBe(false);
    await answer({ value: 'all' });
    expect(session.state().query).toBeUndefined();

    session.narrow({ to: 'b' });
    http.expectOne(`${URL}?filter=to%3Ab`).flush({ value: 'b' });
    await vi.advanceTimersByTimeAsync(0);
    session.close();
    expect(open().state().data).toEqual({ value: 'all' });
    http.expectOne(URL);
  });

  describe('without the box', () => {
    const narrowed = (value: string) => http.expectOne(`${URL}?filter=to%3A${value}`);
    const settle = async () => {
      TestBed.tick();
      await vi.advanceTimersByTimeAsync(0);
    };
    async function lose() {
      boxUp = false;
      connection.set('STALE');
      await settle();
    }

    it('asks for the content at once, and takes a broken module alone for no outage', async () => {
      const session = open();
      await answer({ value: 'one' });
      await next();
      await fail(503);
      expect(refresh).toHaveBeenCalledOnce();
      expect(session.state().offline).toBeUndefined();

      boxUp = false;
      await next();
      http.expectOne(URL).error(new ProgressEvent('error'));
      await settle();
      expect(session.state()).toMatchObject({ data: { value: 'one' }, offline: true });
      session.close();
    });

    it('asks open views again as soon as the box answers', async () => {
      const session = open();
      await answer({ value: 'one' });
      await lose();
      http.expectNone(URL);

      connection.set('ONLINE');
      await settle();
      await answer({ value: 'two' });

      expect(session.state()).toEqual({
        data: { value: 'two' },
        receivedAt: Date.now(),
        failed: false,
      });
      session.close();
    });

    it('notices by its own answer that the box is back', async () => {
      const session = open();
      await answer({ value: 'one' });
      await lose();
      boxUp = true;

      await next();
      await answer({ value: 'two' });

      expect(refresh).toHaveBeenCalledOnce();
      expect(session.state().offline).toBeUndefined();
      session.close();
    });

    it('goes back to the basic view from what is kept', async () => {
      const session = open();
      await answer({ value: 'all' });
      session.narrow({ to: 'b' });
      narrowed('b').flush({ value: 'b' });
      await lose();
      expect(session.state().data).toEqual({ value: 'b' });

      session.narrow({});
      expect(session.state()).toMatchObject({ data: { value: 'all' }, offline: true });
      expect(session.state().query).toBeUndefined();

      connection.set('ONLINE');
      await settle();
      expect(session.state().data).toEqual({ value: 'all' });
      session.close();
    });

    it('does so too when the connection breaks on the way back', async () => {
      const session = open();
      await answer({ value: 'all' });
      session.narrow({ to: 'b' });
      narrowed('b').flush({ value: 'b' });
      await vi.advanceTimersByTimeAsync(0);
      session.narrow({});
      expect(session.state().data).toEqual({ value: 'b' });

      boxUp = false;
      http.expectOne(URL).error(new ProgressEvent('error'));
      await settle();

      expect(session.state()).toMatchObject({ data: { value: 'all' }, offline: true });
      session.close();
    });

    it('hands over nothing of the stay before, not even a late answer', async () => {
      const session = open();
      await answer({ value: 'anna' });
      session.narrow({ to: 'b' });
      const late = narrowed('b');

      admit('stop-a', 'ben');
      expect(session.state().data).toBeNull();
      late.flush({ value: 'anna, b' });
      await vi.advanceTimersByTimeAsync(0);
      expect(session.state().data).toBeNull();

      // the section is still open: it asks anew, for the basic view
      await settle();
      await answer({ value: 'ben' });
      expect(session.state().data).toEqual({ value: 'ben' });
      session.close();
    });

    it('asks for nothing once the stay is over', async () => {
      const session = open();
      await answer({ value: 'anna' });

      store.admit(null, new Map());
      await settle();
      await next();

      http.expectNone(URL);
      expect(session.state().data).toBeNull();
      session.close();
    });
  });

  it('ignores an answer that arrives after closing', async () => {
    const session = open();
    const request = http.expectOne(URL);
    session.close();
    request.flush({ value: 'late' });
    await vi.advanceTimersByTimeAsync(0);

    expect(session.state().data).toBeNull();
    await next();
    http.expectNone(URL);
  });
});
