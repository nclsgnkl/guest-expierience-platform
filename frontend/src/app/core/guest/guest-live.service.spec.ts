import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DeviceTokenStore } from '../api/device-token.store';
import { provideGuestApi } from '../api/provide-guest-api';
import { type LiveSource } from '../modules/module-api';
import { GuestDataService } from './guest-data.service';
import {
  GuestLiveService,
  LIVE_INTERVAL_MS,
  LIVE_RETRY_MS,
  LIVE_TIMEOUT_MS,
} from './guest-live.service';

const URL = '/api/guest/modules/transit/data';

/** Readable when it has a `value`; `pending` while that is empty. */
const SOURCE: LiveSource<{ value: string }> = {
  parse: (data) =>
    typeof (data as { value?: unknown }).value === 'string' ? (data as { value: string }) : null,
  pending: (data) => data.value === '',
};

describe('GuestLiveService', () => {
  const handleUnauthorized = vi.fn();
  let service: GuestLiveService;
  let http: HttpTestingController;
  let tokens: DeviceTokenStore;

  beforeEach(() => {
    vi.useFakeTimers();
    handleUnauthorized.mockReset();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideGuestApi(),
        provideHttpClientTesting(),
        { provide: GuestDataService, useValue: { handleUnauthorized } },
      ],
    });
    tokens = TestBed.inject(DeviceTokenStore);
    tokens.set('token-a');
    service = TestBed.inject(GuestLiveService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.useRealTimers();
    tokens.clear();
  });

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

  it('shows the last answer at once on reopening, but never across pairings', async () => {
    const first = open();
    await answer({ value: 'one' });
    first.close();

    const again = open();
    expect(again.state().data).toEqual({ value: 'one' });
    await answer({ value: 'two' });
    again.close();

    tokens.set('token-b');
    const other = open();
    expect(other.state().data).toBeNull();
    other.close();
  });

  it('drops the last answer once the content has changed', async () => {
    const first = open('stop-a');
    await answer({ value: 'one' });
    first.close();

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
