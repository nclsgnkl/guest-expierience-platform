import { TestBed } from '@angular/core/testing';
import { RouterTestingHarness } from '@angular/router/testing';
import type { DeviceDto, RoomDto, RoomOverridesDto } from '@gxp/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TextService } from '../core/i18n/text.service';
import { Box, provideApp } from '../testing/box';
import { section } from '../testing/guest-screen';
import { textsOf } from '../testing/panel';
import { answerRooms } from '../testing/rooms-page';

/** 25 December, 11:30 in Berlin. */
const NOW = '2026-12-25T10:30:00Z';
const DEVICES = '/api/manager/devices';
const ROOMS = [
  { id: 1, code: '1', displayName: 'Dachstudio' },
  { id: 2, code: '2', displayName: 'Scheune' },
];

describe('RoomsComponent', () => {
  let harness: RouterTestingHarness;
  let box: Box;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
    TestBed.configureTestingModule({ providers: provideApp() });
    TestBed.inject(TextService).choose('de');
    box = new Box();
    await box.loginAs('lisa');
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => vi.useRealTimers());

  async function open(
    devices: Partial<DeviceDto>[],
    rooms: RoomDto[] = ROOMS,
    address = '/rooms',
    answers: Parameters<typeof answerRooms>[2] = {},
  ): Promise<void> {
    await harness.navigateByUrl(address);
    box.answer(
      await box.request('GET', DEVICES),
      devices.map((device, index) => ({ id: index + 1, roomId: 1, createdAt: NOW, ...device })),
    );
    await answerRooms(box, rooms, answers);
    await box.settled(harness.fixture);
  }

  const links = (selector: string) =>
    [...document.querySelectorAll(selector)].map((link) => link.getAttribute('href'));

  it('shows every room with all its screens, but not the revoked ones', async () => {
    await open([
      { name: 'Tablet Flur', lastSeenAt: '2026-12-25T10:29:00Z' },
      { name: 'Tablet Bad', lastSeenAt: '2026-12-25T10:20:00Z' },
      { name: 'Tablet alt', lastSeenAt: '2026-12-25T10:29:00Z', revokedAt: NOW },
      { name: 'Tablet Küche', lastSeenAt: '2026-12-23T20:14:00Z' },
      { name: 'Tablet neu' },
    ]);

    expect(textsOf('.room__name')).toEqual(['Dachstudio', 'Scheune']);
    expect(textsOf('.screen__open')).toEqual([
      'Tablet Flur',
      'Tablet Bad',
      'Tablet Küche',
      'Tablet neu',
    ]);
    expect(textsOf('.seen')).toEqual([
      'Zuletzt gemeldet: gerade eben',
      'Zuletzt gemeldet: vor 10 Minuten',
      'Zuletzt gemeldet: Mi, 23.12., 21:14',
      'Hat sich noch nie gemeldet',
    ]);
    expect(textsOf('.state')).toEqual(['Online', 'Nicht erreichbar', 'Nicht erreichbar', 'Online']);
    expect(links('.screen__open')[1]).toBe('/rooms/screens/2');
  });

  it('leads from a room without a screen to pairing one for it', async () => {
    await open([{ name: 'Tablet' }]);

    expect(textsOf('.none')).toEqual(['Noch kein Bildschirm gekoppelt. Koppeln']);
    expect(links('.none a')).toEqual(['/rooms/pair?room=2']);
  });

  it('begins with a room where there is none', async () => {
    await open([], []);

    expect(links('.head a')).toEqual(['/rooms/new']);
    expect(textsOf('.rooms')[0]).toContain('Es ist noch kein Zimmer angelegt.');
  });

  it('goes to the room of the address, and stays where somebody goes from there', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    await open([], ROOMS, '/rooms#room-2');
    expect(document.activeElement?.id).toBe('room-2');

    (document.activeElement as HTMLElement).blur();
    await harness.navigateByUrl('/rooms');
    await box.settled(harness.fixture);
    expect(document.activeElement?.id).not.toBe('room-2');
  });

  describe('what is different in a room', () => {
    const CARD = { module: 'info', card: 'check-out' };
    const SECTIONS = [
      section('home', 'Home', 0),
      section('info', 'Info', 1),
      section('nearby', 'Umgebung', 2),
    ];
    const HIDDEN = { menuItemKey: 'nearby', enabled: false };
    const RENAMED = { menuItemKey: 'info', sortIndex: 5, label: { de: 'Hausbuch' } };
    const deviations = (room: number) => textsOf(`#room-${room} .entry .text`);
    const state = (room: number) => textsOf(`#room-${room} .foot .result`)[0];
    const alert = () => textsOf('app-room-deviations [role=alert]').join('');

    const openWith = (own: Partial<RoomOverridesDto>, rooms: RoomDto[] = ROOMS) =>
      open([], rooms, '/rooms', {
        sections: SECTIONS,
        overrides: [{ roomId: 1, menu: [], ...own }],
      });

    async function press(room: number, index = 0): Promise<void> {
      document.querySelectorAll<HTMLElement>(`#room-${room} .back`)[index]!.click();
      await box.settled(harness.fixture);
    }

    /** The page reads everything again. */
    async function answerAgain(own: Partial<RoomOverridesDto> = {}, rooms = ROOMS): Promise<void> {
      box.answer(await box.request('GET', DEVICES), []);
      await answerRooms(box, rooms, {
        sections: SECTIONS,
        overrides: [{ roomId: 1, menu: [], ...own }],
      });
      await box.settled(harness.fixture);
    }

    it('lists only that, in plain words, and leads to where it is edited', async () => {
      await openWith({ menu: [RENAMED, HIDDEN], cards: [CARD], widgets: [] }, [
        { ...ROOMS[0]!, artworkAssetId: 12, defaultLanguage: 'en', defaultAppearance: 'dark' },
        ROOMS[1]!,
      ]);

      expect(deviations(1)).toEqual([
        'Eigenes Bild',
        'Sprache zu Beginn: Englisch',
        'Darstellung zu Beginn: Dunkel',
        'Menü: „Info“ heißt hier „Hausbuch“',
        'Menü: „Umgebung“ ausgeblendet',
        'Menü: eigene Reihenfolge',
        'Eigene Aktionskarten: Check-out',
        'Keine Widgets',
      ]);
      expect(textsOf('#room-1 .count')).toEqual(['8']);
      expect([...new Set(links('#room-1 .entry .text'))]).toEqual([
        '/rooms/1/look',
        '/rooms/1/menu',
        '/rooms/1/home',
      ]);
      expect(deviations(2)).toEqual([]);
      expect(state(2)).toBe('Alles wie im Haus eingestellt.');
    });

    it('sets back one thing and keeps the others, against the version it saw', async () => {
      await openWith({ menu: [RENAMED, HIDDEN] });
      await press(1);
      const url = '/api/manager/rooms/1/menu-config';
      box.answer(await box.request('GET', url), [RENAMED, HIDDEN], { ETag: '"v1"' });
      const { request } = await box.request('PUT', url).then((put) => {
        box.answer(put, put.request.body);
        return put;
      });
      expect(request.headers.get('If-Match')).toBe('"v1"');
      // the name is gone, the order and what is hidden stay
      expect(request.body).toEqual([{ menuItemKey: 'info', sortIndex: 5 }, HIDDEN]);
      await answerAgain({ menu: request.body });

      expect(deviations(1)).toEqual(['Menü: „Umgebung“ ausgeblendet', 'Menü: eigene Reihenfolge']);
      expect(state(1)).toContain('Hier gilt wieder');
      expect(document.activeElement?.className).toBe('deviations');
    });

    it('sends the rest of the room along', async () => {
      const room = { ...ROOMS[0]!, artworkAssetId: 12, defaultLanguage: 'en' as const };
      await openWith({}, [room, ROOMS[1]!]);
      await press(1);
      box.answer(await box.request('GET', '/api/manager/rooms/1'), room, { ETag: '"v1"' });

      const { headers, body } = (await box.request('PUT', '/api/manager/rooms/1')).request;
      expect(headers.get('If-Match')).toBe('"v1"');
      expect(body).toEqual({ ...room, artworkAssetId: undefined });
    });

    it('sets back nothing that is not what it showed', async () => {
      await openWith({ widgets: [] });
      await press(1);
      const url = '/api/manager/rooms/1/own-widgets';
      const own = [{ module: 'weather', widget: 'today', settings: {} }];
      box.answer(await box.request('GET', url), { own });
      await answerAgain({ widgets: own });

      expect(box.open(url)).toBe(0);
      expect(alert()).toContain('Nicht zurückgesetzt: Jemand anderes');
      expect(deviations(1)).toEqual(['Eigene Widgets: Wetter heute']);
    });

    it('asks before a choice gets lost, and says what is in the way', async () => {
      await openWith({ menu: [HIDDEN], cards: [CARD] });
      await press(1, 1);
      expect(textsOf('app-confirm p')[0]).toContain('Eigene Aktionskarten: Check-out');
      [...document.querySelectorAll<HTMLElement>('app-confirm button')].at(-1)!.click();
      await box.settled(harness.fixture);
      const url = '/api/manager/rooms/1/own-cards';
      box.answer(await box.request('GET', url), { own: [CARD] });
      const put = await box.request('PUT', url);
      expect(put.request.body).toEqual({ own: null });
      box.refuse(put, 409, 'target-disabled', {}, [
        { scope: 'room:1', reference: 'nearby/tips' },
        { scope: 'room:1', reference: 'nearby/food' },
      ]);
      await box.settled(harness.fixture);

      expect(alert()).toContain('etwas aus Umgebung, und das ist im Menü dieses Zimmers');
      expect(links('app-room-deviations [role=alert] a')).toEqual(['/rooms/1/menu']);
      expect(deviations(1)).toHaveLength(2);
    });

    it('is no subject with a single room, unless there is something', async () => {
      await open([], [ROOMS[0]!]);
      expect(document.querySelector('.deviations')).toBeNull();
    });

    it('can be taken back also when only one room is left', async () => {
      await openWith({ menu: [HIDDEN] }, [ROOMS[0]!]);
      expect(deviations(1)).toEqual(['Menü: „Umgebung“ ausgeblendet']);
      expect(document.querySelector('.add')).toBeNull();
      await press(1);
      const url = '/api/manager/rooms/1/menu-config';
      box.answer(await box.request('GET', url), [HIDDEN]);
      box.answer(await box.request('PUT', url), []);
      await answerAgain({}, [ROOMS[0]!]);
      expect(state(1)).toContain('Hier gilt wieder');
    });
  });
});
