import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationInitStatus } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RouterTestingHarness } from '@angular/router/testing';
import type { GuestContent } from '@gxp/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../app.component';
import { appConfig } from '../../app.config';
import { CONTENT_CACHE_KEY, POLL_INTERVAL_MS } from '../guest/guest-data.service';
import { HOME_RETURN_MS } from '../home-return/home-return.service';
import { PreferencesService } from '../preferences/preferences.service';
import type { FromManager, ToManager } from './preview';

const CONTENT = '/api/guest/content';
/** What a kiosk paired in the same browser has stored. */
const KIOSK = {
  'gxp.device-token': 'kiosk-token',
  [CONTENT_CACHE_KEY]: '{"payload":"of the kiosk"}',
  'gxp.cache.module.wlan': '{"stay":"of the kiosk"}',
  'gxp.cache.session': 'of an old kiosk',
};

function content(appearances = ['light', 'dark']): GuestContent {
  const both = (text: string) => ({ de: text, en: text });
  const settingsEntry = {
    id: 'einstellungen',
    label: both('Einstellungen'),
    icon: 'phosphorGearSix',
    route: '/einstellungen',
  };
  return {
    property: {
      name: 'Haus',
      brand: { primary: '#f45aa8', primaryDeep: '#cc49af', secondary: '#8a5cf6' },
    },
    room: { code: '1', displayName: 'Zimmer 1' },
    occupancy: 'OCCUPIED',
    guestDisplayName: 'Familie Beispiel',
    stayEndsAt: '2099-01-01T10:00:00Z',
    stayKey: 'example',
    settings: {
      languages: [
        { code: 'de', shortLabel: 'DE', label: 'Deutsch', locale: 'de-DE' },
        { code: 'en', shortLabel: 'EN', label: 'English', locale: 'en-GB' },
      ],
      appearances: appearances.map((mode) => ({ mode, icon: 'phosphorSun' })),
      defaultLanguage: 'de',
      defaultAppearance: appearances[0],
    },
    preference: {},
    menu: {
      items: [
        { key: 'home', label: both('Home'), icon: 'phosphorHouse', route: '/', sortIndex: 0 },
      ],
      settingsEntry,
    },
    standby: { headline: both('Standby'), message: both('Bis bald') },
    home: {
      headline: both('Willkommen'),
      subtitle: both(''),
      paragraph: both(''),
      actionCards: [],
      widgets: [],
    },
  } as unknown as GuestContent;
}

describe('the preview of the manager app', () => {
  const told: ToManager[] = [];
  const manager = {
    postMessage: vi.fn((message: ToManager, _origin: string) => void told.push(message)),
  };
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers();
    told.length = 0;
    manager.postMessage.mockClear();
    localStorage.clear();
    sessionStorage.clear();
    Object.entries(KIOSK).forEach(([key, value]) => localStorage.setItem(key, value));
    globalThis.matchMedia ??= (() => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof matchMedia;
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function start(framed = true): void {
    if (framed) {
      vi.spyOn(window, 'parent', 'get').mockReturnValue(manager as unknown as Window);
    }
    TestBed.configureTestingModule({
      providers: [...appConfig.providers, provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  }

  function say(message: FromManager, from: object = manager, origin = location.origin): void {
    window.dispatchEvent(
      new MessageEvent('message', { data: message, origin, source: from as Window }),
    );
  }

  const settled = () => vi.advanceTimersByTimeAsync(0);
  const stored = () => ({ ...Object.fromEntries(storedEntries()) });
  function storedEntries(): [string, string][] {
    return Array.from({ length: localStorage.length }, (_, index) => {
      const key = localStorage.key(index)!;
      return [key, localStorage.getItem(key)!];
    });
  }

  /** The app as the manager sees it, on the screen at `url`. */
  async function shown(look: object = {}, answer = content(), url = '/'): Promise<void> {
    start();
    say({ gxpPreview: 'start', token: 'preview-token', ...look });
    await settled();
    http.expectOne(CONTENT).flush(answer);
    await TestBed.inject(ApplicationInitStatus).donePromise;
    TestBed.createComponent(App);
    const opened = RouterTestingHarness.create(url);
    await settled();
    await opened;
    TestBed.tick();
  }

  it('asks the page around it for the token and takes it from nobody else', async () => {
    start();
    expect(manager.postMessage).toHaveBeenCalledExactlyOnceWith(
      { gxpPreview: 'ready' },
      location.origin,
    );

    say({ gxpPreview: 'start', token: 'foreign' }, manager, 'https://elsewhere.example');
    say({ gxpPreview: 'start', token: 'foreign' }, window);
    await settled();
    http.expectNone(CONTENT);

    say({ gxpPreview: 'start', token: 'preview-token' });
    await settled();
    const request = http.expectOne(CONTENT);
    expect(request.request.headers.get('Authorization')).toBe('Bearer preview-token');
  });

  it('leaves everything a kiosk in the same browser has stored as it is', async () => {
    const read = vi.spyOn(Object.getPrototypeOf(localStorage), 'getItem');
    await shown({ language: 'en', theme: 'dark' });
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    http.expectOne(CONTENT).flush(null, { status: 304, statusText: 'Not Modified' });
    await settled();

    expect(read).not.toHaveBeenCalled();
    expect(stored()).toEqual(KIOSK);
    expect(sessionStorage.length).toBe(0);
  });

  it('shows the language and theme the manager wants, and says what is shown', async () => {
    await shown({ language: 'en' });
    expect(told.at(-1)).toEqual({ gxpPreview: 'shown', language: 'en', theme: 'light' });

    say({ gxpPreview: 'show', theme: 'dark' });
    TestBed.tick();
    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(told.at(-1)).toEqual({ gxpPreview: 'shown', language: 'en', theme: 'dark' });
  });

  it('shows both themes also where only the setting of the tablet decides', async () => {
    await shown({ theme: 'dark' }, content(['system']));
    expect(told.at(-1)).toMatchObject({ theme: 'dark' });

    say({ gxpPreview: 'show', theme: 'light' });
    TestBed.tick();
    expect(told.at(-1)).toMatchObject({ theme: 'light' });
  });

  it('lets the controls of the guest work without storing anything on the box', async () => {
    await shown();

    TestBed.inject(PreferencesService).setLanguage('en');
    TestBed.tick();
    await settled();

    expect(told.at(-1)).toMatchObject({ language: 'en' });
    http.verify();
  });

  it('stays where the manager left it', async () => {
    await shown({}, content(), '/einstellungen');
    expect(document.querySelector('app-settings')).not.toBeNull();

    for (let passed = 0; passed <= HOME_RETURN_MS; passed += POLL_INTERVAL_MS) {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
      http.expectOne(CONTENT).flush(null, { status: 304, statusText: 'Not Modified' });
    }

    expect(document.querySelector('app-settings')).not.toBeNull();
  });

  it('tells the manager when the token has ended, and never begins to pair', async () => {
    await shown();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    http.expectOne(CONTENT).flush(null, { status: 401, statusText: 'Unauthorized' });
    await vi.advanceTimersByTimeAsync(10 * POLL_INTERVAL_MS);
    TestBed.tick();

    expect(told.at(-1)).toEqual({ gxpPreview: 'ended' });
    expect(document.querySelector('app-pairing')).toBeNull();
    http.verify();
    expect(stored()).toEqual(KIOSK);
  });

  it('cannot be switched on in a kiosk, which goes on with its own token', async () => {
    start(false);
    say({ gxpPreview: 'start', token: 'foreign' }, window);
    await settled();

    const request = http.expectOne(CONTENT);
    expect(request.request.headers.get('Authorization')).toBe('Bearer kiosk-token');
    request.flush(null, { status: 401, statusText: 'Unauthorized' });
    await settled();
    expect(localStorage.getItem('gxp.device-token')).toBeNull();
    expect(manager.postMessage).not.toHaveBeenCalled();
  });
});
