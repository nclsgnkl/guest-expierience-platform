import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { GuestContent } from '@gxp/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DeviceTokenStore } from '../api/device-token.store';
import { provideGuestApi } from '../api/provide-guest-api';
import { GUEST_MODULES, type LiveSource, type ModuleDefinition } from '../modules/module-api';
import { GuestBootstrapService } from './guest-bootstrap.service';
import { CONTENT_CACHE_KEY, GuestDataService, POLL_INTERVAL_MS } from './guest-data.service';
import { GuestLiveService } from './guest-live.service';
import {
  MODULE_DATA_MAX_CHARS,
  MODULE_DATA_PREFIX,
  MODULE_DATA_WRITE_MS,
  ModuleDataStore,
  contentKey,
  widgetContentKey,
} from './module-data.store';
import { PREFERENCE_GATEWAY } from '../preferences/preference-gateway';
import { HttpPreferenceGateway } from '../preferences/http-preference-gateway';
import { PreferencesService } from '../preferences/preferences.service';

/**
 * What the kiosk keeps while the box is gone, and that none of it outlives the
 * stay: the three services together, with the answers of the box and restarts.
 */
const CONTENT_URL = '/api/guest/content';
const DATA_URL = '/api/guest/modules/transit/data';
const ENTRY = MODULE_DATA_PREFIX + 'transit';
const WIDGET_URL = '/api/guest/widgets/transit/next/data';
const WIDGET_ENTRY = MODULE_DATA_PREFIX + 'transit/next';
const HOUR = 60 * 60_000;
const NOW = Date.parse('2026-12-23T09:00:00Z');
const CHECK_OUT = '2026-12-23T10:00:00Z';

const SOURCE: LiveSource<{ note: string }> = {
  parse: (data) =>
    typeof (data as { note?: unknown }).note === 'string' ? (data as { note: string }) : null,
};
const MODULE: ModuleDefinition = {
  key: 'transit',
  parse: (view) => view as object,
  resolve: (content) => content,
  component: class {},
  live: SOURCE,
  widgets: { next: { component: class {}, height: 9, live: SOURCE } },
};

const BRAND = { primary: '#f45aa8', primaryDeep: '#cc49af', secondary: '#8a5cf6' };

/** The content for the guest `name`, or for the vacant room. */
function contentOf(
  name: string | null,
  {
    stayEndsAt = CHECK_OUT as string | null,
    stayKey = `stay-of-${name}` as string | undefined,
    stop = 'a' as string | null,
    widget = true,
    settingsVersion = null as string | null,
  } = {},
): GuestContent {
  return {
    property: { name: 'Haus', brand: BRAND },
    room: { code: '1', displayName: 'Zimmer 1' },
    occupancy: name === null ? 'VACANT' : 'OCCUPIED',
    settings: {
      languages: [
        { code: 'de', shortLabel: 'DE', label: 'Deutsch', locale: 'de-DE' },
        { code: 'en', shortLabel: 'EN', label: 'English', locale: 'en-GB' },
      ],
      appearances: [{ mode: 'light', icon: 'phosphorSun' }],
      defaultLanguage: 'de',
      defaultAppearance: 'light',
    },
    menu: {
      items: [
        {
          key: 'transit',
          label: { de: 'Abfahrten' },
          icon: 'phosphorBus',
          route: '/transit',
          sortIndex: 0,
          ...(stop !== null && { module: { stop } }),
        },
      ],
      settingsEntry: {
        id: 'einstellungen',
        label: { de: 'Einstellungen' },
        icon: 'phosphorGearSix',
        route: '/einstellungen',
      },
    },
    standby: { headline: { de: 'Haus' }, message: { de: 'Hallo' } },
    // the wire says null for a vacant room, although the model says absent
    ...(name === null
      ? ({
          guestDisplayName: null,
          stayEndsAt: null,
          stayKey: null,
          preference: null,
          home: null,
        } as object)
      : {
          guestDisplayName: name,
          stayEndsAt: stayEndsAt ?? undefined,
          stayKey,
          preference: { language: 'en' },
          home: {
            headline: { de: `Hallo ${name}` },
            subtitle: { de: '' },
            paragraph: { de: '' },
            actionCards: [],
            widgets: widget
              ? [{ module: 'transit', widget: 'next', title: { de: 'Abfahrten' }, settingsVersion }]
              : [],
          },
        }),
  } as GuestContent;
}

describe('data kept without the box', () => {
  let http: HttpTestingController;
  let guest: GuestDataService;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    localStorage.clear();
    start();
    TestBed.inject(DeviceTokenStore).set('token');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    localStorage.clear();
  });

  /** A new page: only the storage is left. */
  function start() {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideGuestApi(),
        provideHttpClientTesting(),
        { provide: GUEST_MODULES, useValue: [MODULE] },
        { provide: PREFERENCE_GATEWAY, useClass: HttpPreferenceGateway },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    guest = TestBed.inject(GuestDataService);
  }

  const settle = async () => {
    await vi.advanceTimersByTimeAsync(0);
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(0);
  };

  /** The box answers the pending content request; without content it is gone. */
  async function box(content?: GuestContent) {
    const request = http.expectOne(CONTENT_URL);
    if (content) {
      request.flush(content, { headers: { etag: '"x"' } });
    } else {
      request.error(new ProgressEvent('error'));
    }
    await settle();
  }

  async function boot(content?: GuestContent) {
    void TestBed.inject(GuestBootstrapService).run();
    await settle();
    await box(content);
  }

  async function poll(content?: GuestContent) {
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    await box(content);
  }

  const open = (stop = 'a') =>
    TestBed.inject(GuestLiveService).open('transit', SOURCE, contentKey({ stop }));

  /** Opens the section, answers it, and leaves it. */
  async function visit(body: object, stop = 'a') {
    const session = open(stop);
    http.expectOne(DATA_URL).flush(body);
    await settle();
    session.close();
  }

  /** What the section shows at once on opening. */
  function kept(stop = 'a'): unknown {
    const session = open(stop);
    const { data } = session.state();
    session.close();
    http.match(DATA_URL);
    return data;
  }

  const stored = () => Object.values({ ...localStorage }).join('\n');

  it('shows the last answer after a restart without the box', async () => {
    await boot(contentOf('Anna'));
    await visit({ note: 'for Anna' });

    start();
    await boot();

    expect(guest.connection()).toBe('STALE');
    expect(kept()).toEqual({ note: 'for Anna' });
  });

  describe('of a widget', () => {
    const openWidget = (stop = 'a', version: string | null = null) =>
      TestBed.inject(GuestLiveService).openWidget(
        'transit',
        'next',
        SOURCE,
        widgetContentKey({ stop }, version),
      );

    function keptByWidget(stop = 'a', version: string | null = null): unknown {
      const session = openWidget(stop, version);
      const { data } = session.state();
      session.close();
      http.match(WIDGET_URL);
      return data;
    }

    beforeEach(async () => {
      await boot(contentOf('Anna'));
      const session = openWidget();
      http.expectOne(WIDGET_URL).flush({ note: 'three departures' });
      await settle();
      session.close();
      await visit({ note: 'the board' });
    });

    it('is kept beside the one of its section, also after a restart', async () => {
      start();
      await boot();

      expect(keptByWidget()).toEqual({ note: 'three departures' });
      expect(kept()).toEqual({ note: 'the board' });
    });

    it('goes when the widget does, and leaves the section its own', async () => {
      await poll(contentOf('Anna', { widget: false }));

      expect(localStorage.getItem(WIDGET_ENTRY)).toBeNull();
      expect(keptByWidget()).toBeNull();
      expect(kept()).toEqual({ note: 'the board' });
    });

    it.each([
      ['when its content changed', contentOf('Anna', { stop: 'b' })],
      ['when it was set anew, on any device', contentOf('Anna', { settingsVersion: 'v2' })],
      ['with the next guest', contentOf('Ben')],
      ['when the room is vacant', contentOf(null)],
    ])('goes %s', async (_, content) => {
      await poll(content);

      expect(localStorage.getItem(WIDGET_ENTRY)).toBeNull();
      expect(keptByWidget()).toBeNull();
      expect(keptByWidget('b')).toBeNull();
      expect(keptByWidget('a', 'v2')).toBeNull();
    });
  });

  it('writes the first answer, then at most every five minutes', async () => {
    await boot(contentOf('Anna'));
    await visit({ note: 'one' });
    await visit({ note: 'two' });
    expect(localStorage.getItem(ENTRY)).toContain('one');
    expect(kept()).toEqual({ note: 'two' });

    vi.advanceTimersByTime(MODULE_DATA_WRITE_MS);
    http.match(CONTENT_URL);
    await visit({ note: 'three' });
    expect(localStorage.getItem(ENTRY)).toContain('three');
  });

  it('holds a very long answer in memory only', async () => {
    await boot(contentOf('Anna'));
    await visit({ note: 'x'.repeat(MODULE_DATA_MAX_CHARS) });

    expect(kept()).not.toBeNull();
    expect(localStorage.getItem(ENTRY)).toBeNull();
  });

  describe('when the stay ends', () => {
    /** Nothing in memory or storage that tells about Anna. */
    function expectNothingLeft() {
      expect(guest.occupancy()).toBe('VACANT');
      expect(guest.config()?.home).toBeNull();
      expect(guest.preferenceOverride()).toBeNull();
      expect(JSON.stringify(guest.payload())).not.toMatch(/Anna|stayEndsAt|module/);
      expect(stored()).not.toMatch(/Anna|stayEndsAt|"module"/);
      expect(kept()).toBeNull();
      // the property itself is still there for the standby screen
      expect(guest.config()?.standbyMessage['de']).toBe('Hallo');
    }

    it('goes vacant by itself without the box, and stays so until it answers', async () => {
      await boot(contentOf('Anna'));
      await visit({ note: 'for Anna' });
      await poll();
      expect(guest.occupancy()).toBe('OCCUPIED');

      vi.setSystemTime(Date.parse(CHECK_OUT));
      await poll();
      expectNothingLeft();
      await poll();
      expectNothingLeft();

      // extended meanwhile: the answer comes in full, not as "unchanged"
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
      const request = http.expectOne(CONTENT_URL);
      expect(request.request.headers.has('If-None-Match')).toBe(false);
      request.flush(contentOf('Anna', { stayEndsAt: '2026-12-24T10:00:00Z' }));
      await settle();
      expect(guest.occupancy()).toBe('OCCUPIED');
      expect(guest.connection()).toBe('ONLINE');
    });

    it('never shows it on a start after the end', async () => {
      await boot(contentOf('Anna'));
      await visit({ note: 'for Anna' });

      start();
      vi.setSystemTime(Date.parse(CHECK_OUT) + HOUR);
      await boot();
      expectNothingLeft();
    });

    it('counts an answer with an error as unreachable, too', async () => {
      await boot(contentOf('Anna'));
      vi.setSystemTime(Date.parse(CHECK_OUT));
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
      http.expectOne(CONTENT_URL).flush({}, { status: 503, statusText: 'x' });
      await settle();
      expectNothingLeft();
    });

    it('knows an extension from before the outage', async () => {
      await boot(contentOf('Anna'));
      await poll(contentOf('Anna', { stayEndsAt: '2026-12-24T10:00:00Z' }));
      vi.setSystemTime(Date.parse(CHECK_OUT) + HOUR);
      await poll();
      expect(guest.occupancy()).toBe('OCCUPIED');
    });

    it('lets a permanent stay go on', async () => {
      await boot(contentOf('Anna', { stayEndsAt: '9999-12-31T00:00:00Z' }));
      vi.setSystemTime(NOW + 5 * 365 * 24 * HOUR);
      await poll();
      expect(guest.occupancy()).toBe('OCCUPIED');
    });

    it.each([
      ['the clock starts far in the past', CHECK_OUT, 0],
      ['the end is unknown', null, NOW],
    ])('would rather be vacant when %s', async (_, stayEndsAt, clock) => {
      await boot(contentOf('Anna', { stayEndsAt }));
      await visit({ note: 'for Anna' });

      start();
      vi.setSystemTime(clock);
      await boot();
      expectNothingLeft();
    });

    it.each(['the box is gone', 'another guest of that name is there'])(
      'shows nothing of a cache that cannot tell whose it is when %s',
      async (box) => {
        await boot(contentOf('Anna'));
        await visit({ note: 'for Anna' });
        const old = JSON.parse(localStorage.getItem(CONTENT_CACHE_KEY)!);
        delete old.payload.stayKey;
        localStorage.setItem(CONTENT_CACHE_KEY, JSON.stringify(old));
        // as it was written before there was a key
        const entry = JSON.parse(localStorage.getItem(ENTRY)!);
        localStorage.setItem(ENTRY, JSON.stringify({ ...entry, stay: `["${CHECK_OUT}","Anna"]` }));

        start();
        if (box === 'the box is gone') {
          await boot();
          expectNothingLeft();
        } else {
          await boot(contentOf('Anna', { stayKey: 'another-stay' }));
          expect(kept()).toBeNull();
        }
        expect(localStorage.getItem(ENTRY)).toBeNull();
      },
    );

    it('goes on when the clock is only an hour behind after a power cut', async () => {
      await boot(contentOf('Anna'));
      start();
      vi.setSystemTime(NOW - HOUR);
      await boot();
      expect(guest.occupancy()).toBe('OCCUPIED');
    });

    it('leaves nothing in a storage that takes nothing any more', async () => {
      await boot(contentOf('Anna'));
      await visit({ note: 'for Anna' });
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError');
      });

      vi.setSystemTime(Date.parse(CHECK_OUT));
      await poll();

      expect(stored()).not.toContain('Anna');
      expect(guest.occupancy()).toBe('VACANT');
    });

    it('forgets the language the guest chose', async () => {
      await boot(contentOf('Anna'));
      const preferences = TestBed.inject(PreferencesService);
      expect(preferences.language()).toBe('en');

      vi.setSystemTime(Date.parse(CHECK_OUT));
      await poll();
      expect(preferences.language()).toBe('de');
    });
  });

  describe('deletes it', () => {
    beforeEach(async () => {
      await boot(contentOf('Anna'));
      await visit({ note: 'for Anna' });
    });

    it.each([
      ['with the next guest, without a vacant room between', contentOf('Ben')],
      [
        'with another stay of the same name and check-out',
        contentOf('Anna', { stayKey: 'another-stay' }),
      ],
      ['when the room is vacant', contentOf(null)],
      ['when the section is gone', contentOf('Anna', { stop: null })],
      ['when its content changed', contentOf('Anna', { stop: 'b' })],
    ])('%s', async (_, content) => {
      await poll(content);
      expect(localStorage.getItem(ENTRY)).toBeNull();
      expect(kept()).toBeNull();
      expect(kept('b')).toBeNull();
    });

    it.each([
      ['the next guest', contentOf('Ben')],
      ['a vacant room', contentOf(null)],
    ])('when a restart finds %s', async (_, content) => {
      start();
      await boot(content);
      expect(stored()).not.toContain('Anna');
      expect(kept()).toBeNull();
    });

    it('when it names another stay than the content (a deletion the power cut undid)', async () => {
      const old = localStorage.getItem(ENTRY)!;
      await poll(contentOf('Ben'));
      localStorage.setItem(ENTRY, old);

      start();
      await boot();
      expect(guest.config()?.home?.headline['de']).toBe('Hallo Ben');
      expect(kept()).toBeNull();
      expect(localStorage.getItem(ENTRY)).toBeNull();
    });

    it('when there is no content any more to tell whose it is', async () => {
      localStorage.removeItem(CONTENT_CACHE_KEY);
      start();
      await boot();
      expect(guest.connection()).toBe('DISCONNECTED');
      expect(localStorage.getItem(ENTRY)).toBeNull();
    });

    it('when the device is unpaired', async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
      http.expectOne(CONTENT_URL).flush({}, { status: 401, statusText: 'x' });
      await settle();
      expect(stored()).toBe('');
      expect(kept()).toBeNull();
    });

    it.each([
      ['a form this version cannot read', (entry: object) => ({ ...entry, raw: { old: 1 } })],
      ['no record at all', () => 'nonsense'],
      [
        'an answer from the future: the clock was set back',
        (entry: object) => ({
          ...entry,
          receivedAt: NOW + HOUR,
        }),
      ],
    ])('when it is %s', async (_, change) => {
      const record = JSON.parse(localStorage.getItem(ENTRY)!) as object;
      localStorage.setItem(ENTRY, JSON.stringify(change(record)));

      start();
      await boot();
      expect(kept()).toBeNull();
      expect(localStorage.getItem(ENTRY)).toBeNull();
    });
  });

  it.each([
    ['extended', contentOf('Anna', { stayEndsAt: '2026-12-30T10:00:00Z' })],
    ['renamed', contentOf('Anna und Tom', { stayKey: 'stay-of-Anna' })],
  ])('resets nothing when the stay is %s', async (_, content) => {
    await boot(contentOf('Anna'));
    await visit({ note: 'for Anna' });
    const preferences = TestBed.inject(PreferencesService);
    preferences.setLanguage('de');
    const { epoch } = TestBed.inject(ModuleDataStore);
    const before = epoch();

    await poll(content);

    expect(epoch()).toBe(before);
    expect(kept()).toEqual({ note: 'for Anna' });
    expect(preferences.language()).toBe('de');
  });

  it('forgets the language with another guest of the same name', async () => {
    await boot(contentOf('Anna'));
    const preferences = TestBed.inject(PreferencesService);
    preferences.setLanguage('de');

    await poll(contentOf('Anna', { stayKey: 'another-stay' }));

    expect(preferences.language()).toBe('en'); // the one stored for that stay
  });

  it('sends a choice, and its later attempts, for the stay it was made in', async () => {
    const PREFERENCES_URL = '/api/guest/preferences';
    await boot(contentOf('Anna'));
    const preferences = TestBed.inject(PreferencesService);
    preferences.setLanguage('de');
    const first = http.expectOne(PREFERENCES_URL);
    expect(first.request.body).toMatchObject({ stayKey: 'stay-of-Anna', language: 'de' });
    first.error(new ProgressEvent('error'));

    // the guest changes before the next attempt
    void guest.refresh();
    await box(contentOf('Anna', { stayKey: 'another-stay' }));
    await vi.advanceTimersByTimeAsync(250);
    const second = http.expectOne(PREFERENCES_URL);
    expect(second.request.body).toMatchObject({ stayKey: 'stay-of-Anna' });
    second.flush({ code: 'stay-changed' }, { status: 409, statusText: 'x' });
    await settle();
    await box(contentOf('Anna', { stayKey: 'another-stay' }));
    await vi.advanceTimersByTimeAsync(5_000);
    http.expectNone(PREFERENCES_URL);

    preferences.setLanguage('de');
    const next = http.expectOne(PREFERENCES_URL);
    expect(next.request.body).toMatchObject({ stayKey: 'another-stay', language: 'de' });
  });

  it('drops a choice made before the kiosk knew of the new guest', async () => {
    await boot(contentOf('Anna'));
    const preferences = TestBed.inject(PreferencesService);
    preferences.setLanguage('de');
    http
      .expectOne('/api/guest/preferences')
      .flush({ code: 'stay-changed' }, { status: 409, statusText: 'x' });
    await settle();

    await box(contentOf('Anna', { stayKey: 'another-stay' })); // asked for at once

    expect(preferences.language()).toBe('en'); // the one stored for that stay
    http.expectNone('/api/guest/preferences');
  });

  it('asks again after a change of its own, not trusting a request under way', async () => {
    await boot(contentOf('Anna'));
    void guest.refresh();
    let caughtUp = false;
    void guest.refreshAnew().then(() => (caughtUp = true));
    await settle();
    await box(contentOf('Anna'));
    expect(caughtUp).toBe(false);

    await box(contentOf('Anna', { settingsVersion: 'v2' }));
    expect(caughtUp).toBe(true);
    expect(guest.config()?.home?.widgets[0]?.settingsVersion).toBe('v2');
  });

  describe('a late answer', () => {
    it('to the section does not come back after the guest has changed', async () => {
      await boot(contentOf('Anna'));
      const session = open();
      const late = http.expectOne(DATA_URL);
      void guest.refresh();
      await settle();
      await box(contentOf('Ben'));

      late.flush({ note: 'for Anna' });
      await settle();

      expect(session.state().data).toBeNull();
      expect(stored()).not.toContain('Anna');
      session.close();
    });

    it('with the content does not undo the unpairing, nor reach the next pairing', async () => {
      await boot(contentOf('Anna'));
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
      const late = http.expectOne(CONTENT_URL);
      guest.handleUnauthorized();
      const tokens = TestBed.inject(DeviceTokenStore);

      tokens.set('another-token');
      void TestBed.inject(GuestBootstrapService).run();
      await settle();
      const [current] = http.match((request) => request.url === CONTENT_URL);
      late.flush({}, { status: 401, statusText: 'x' });
      await settle();
      expect(tokens.token()).toBe('another-token');

      current!.flush(contentOf('Ben'));
      await settle();
      expect(guest.config()?.home?.headline['de']).toBe('Hallo Ben');
      expect(stored()).not.toContain('Anna');
    });
  });

  it('gives way to the property content when the storage is full', async () => {
    await boot(contentOf('Anna'));
    await visit({ note: 'for Anna' });
    const set = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (this.getItem(ENTRY) !== null) {
        throw new DOMException('full', 'QuotaExceededError');
      }
      set.call(this, key, value);
    });

    await poll({ ...contentOf('Anna'), property: { name: 'Neuer Name', brand: BRAND } });

    expect(localStorage.getItem(CONTENT_CACHE_KEY)).toContain('Neuer Name');
    expect(localStorage.getItem(ENTRY)).toBeNull();
    expect(kept()).toEqual({ note: 'for Anna' }); // still in memory
  });

  it('asks for the content only once at a time, whoever asks', async () => {
    await boot(contentOf('Anna'));
    const { epoch } = TestBed.inject(ModuleDataStore);
    const before = epoch();
    void guest.refresh();
    void guest.refresh();
    await settle();
    await box(contentOf('Anna')); // one request, or this fails
    expect(epoch()).toBe(before);
  });
});
