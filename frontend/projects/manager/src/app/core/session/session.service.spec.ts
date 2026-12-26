import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Box, provideBox, tokenOf } from '../../testing/box';
import { SessionService } from './session.service';

const MINUTE = 60_000;
const INFO = '/api/system/info';

describe('SessionService', () => {
  let session: SessionService;
  let box: Box;
  let http: HttpClient;

  beforeEach(async () => {
    vi.useFakeTimers();
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({ providers: provideBox() });
    session = TestBed.inject(SessionService);
    http = TestBed.inject(HttpClient);
    box = new Box();
    await box.loginAs('lisa');
  });

  afterEach(() => vi.useRealTimers());

  function type(): void {
    document.dispatchEvent(new Event('input'));
  }

  async function settled(): Promise<void> {
    for (let i = 0; i < 20; i++) {
      await Promise.resolve();
    }
  }

  it('sends the token with requests and stores it nowhere', async () => {
    http.get('/api/manager/rooms').subscribe();

    expect(tokenOf(await box.request('GET', '/api/manager/rooms'))).toBe('Bearer token-1');
    expect(localStorage.length + sessionStorage.length).toBe(0);
    expect(document.cookie + location.href).not.toContain('token-1');
  });

  it('logs in with the name as accounts are written, however the phone capitalised it', async () => {
    void session.login(' Lisa ', 'secret');

    const login = await box.acceptLogin('lisa');

    expect(login.request.body).toEqual({ username: 'lisa', password: 'secret' });
  });

  it('warns two minutes before the end and ends the session by the clock', () => {
    vi.advanceTimersByTime(8 * MINUTE - 1000);
    expect(session.minutesLeft()).toBeUndefined();

    vi.advanceTimersByTime(1000);
    expect(session.minutesLeft()).toBe(2);
    vi.advanceTimersByTime(MINUTE);
    expect(session.minutesLeft()).toBe(1);
    expect(session.needsLogin()).toBe(false);

    vi.advanceTimersByTime(MINUTE);
    expect(session.needsLogin()).toBe(true);
    expect(session.end()).toBe('idle');
    expect(session.signedIn()).toBe(true);
    expect(box.open(INFO)).toBe(0);
  });

  it('is extended by every answer', async () => {
    vi.advanceTimersByTime(9 * MINUTE);
    http.get('/api/manager/rooms').subscribe();
    box.answer(await box.request('GET', '/api/manager/rooms'), []);

    expect(session.minutesLeft()).toBeUndefined();
    vi.advanceTimersByTime(8 * MINUTE - 1000);
    expect(session.minutesLeft()).toBeUndefined();
  });

  it('asks the box while somebody types, but only now and then', async () => {
    type();
    expect(box.open(INFO)).toBe(0);

    vi.advanceTimersByTime(2 * MINUTE);
    type();
    type();
    box.answer(await box.request('GET', INFO), {});
    type();
    expect(box.open(INFO)).toBe(0);

    vi.advanceTimersByTime(9 * MINUTE);
    expect(session.minutesLeft()).toBe(1);
    type();
    box.answer(await box.request('GET', INFO), {});
    expect(session.minutesLeft()).toBeUndefined();
  });

  it('sends a refused change again after the login, unchanged and with the new token', async () => {
    const saved = firstValueFrom(http.put('/api/manager/property', { name: 'Haus' }));
    const refused = await box.request('PUT', '/api/manager/property');
    box.refuse(refused, 401);
    await settled();

    expect(session.needsLogin()).toBe(true);
    expect(session.end()).toBe('ended');
    expect(session.changeWaiting()).toBe(true);

    await box.loginAs('lisa');
    const again = await box.request('PUT', '/api/manager/property');
    expect(again.request.body).toEqual({ name: 'Haus' });
    expect(tokenOf(again)).toBe('Bearer token-2');
    box.answer(again, { name: 'Haus' });

    await expect(saved).resolves.toEqual({ name: 'Haus' });
    expect(session.changeWaiting()).toBe(false);
  });

  it('holds back a request made after the end until the login', async () => {
    vi.advanceTimersByTime(10 * MINUTE);
    http.get('/api/manager/rooms').subscribe();
    await settled();
    expect(box.open('/api/manager/rooms')).toBe(0);

    await box.loginAs('lisa');

    expect(tokenOf(await box.request('GET', '/api/manager/rooms'))).toBe('Bearer token-2');
  });

  it('never sends what one user entered for another', async () => {
    const page = session.page();
    const saved = firstValueFrom(http.put('/api/manager/property', { name: 'Haus' }));
    box.refuse(await box.request('PUT', '/api/manager/property'), 401);
    await settled();

    await box.loginAs('tom');

    await expect(saved).rejects.toMatchObject({ status: 401 });
    expect(box.open('/api/manager/property')).toBe(0);
    expect(session.page()).toBe(page + 1);
  });

  it('does not end the new session for a late answer to the old token', async () => {
    http.get('/api/manager/rooms').subscribe();
    const late = await box.request('GET', '/api/manager/rooms');
    await box.loginAs('lisa');

    box.refuse(late, 401);
    await settled();

    expect(session.needsLogin()).toBe(false);
    expect(tokenOf(await box.request('GET', '/api/manager/rooms'))).toBe('Bearer token-2');
  });

  it('logs in again by itself after changing the password', async () => {
    const changed = session.changePassword('secret', 'new-secret');
    const change = await box.request('PUT', '/api/manager/password');
    expect(tokenOf(change)).toBe('Bearer token-1');
    change.flush(null);

    const login = await box.acceptLogin('lisa');
    await changed;

    expect(login.request.body).toEqual({ username: 'lisa', password: 'new-secret' });
    expect(session.needsLogin()).toBe(false);
    expect(session.end()).toBe('ended');
  });

  it('asks for the new password when that login fails', async () => {
    const changed = session.changePassword('secret', 'new-secret');
    (await box.request('PUT', '/api/manager/password')).flush(null);
    (await box.request('POST', '/api/manager/login')).error(new ProgressEvent('error'));
    await changed;

    expect(session.needsLogin()).toBe(true);
    expect(session.end()).toBe('changed');
  });

  it('logs out even when the box does not answer', async () => {
    const loggedOut = session.logout();
    (await box.request('POST', '/api/manager/logout')).error(new ProgressEvent('error'));
    await loggedOut;

    expect(session.signedIn()).toBe(false);
    expect(session.currentToken()).toBeUndefined();
  });

  it('goes by the clock of the box', async () => {
    box.ahead = 3 * 60 * MINUTE;
    await box.loginAs('lisa');

    expect(session.now().getTime()).toBe(Date.now() + 3 * 60 * MINUTE);
    vi.advanceTimersByTime(8 * MINUTE - 1);
    expect(session.minutesLeft()).toBeUndefined();
  });
});
