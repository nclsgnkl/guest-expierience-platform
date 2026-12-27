import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  DeviceDto,
  MenuItemConfigEntryDto,
  MenuItemDefinitionDto,
  RoomDto,
  StayDto,
} from '@gxp/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TextService } from '../core/i18n/text.service';
import { Box, PROPERTY, provideApp } from '../testing/box';
import { section } from '../testing/guest-screen';
import { OverviewComponent } from './overview.component';

/** 25 December, 11:30 in Berlin. */
const NOW = '2026-12-25T10:30:00Z';

describe('OverviewComponent', () => {
  let fixture: ComponentFixture<OverviewComponent>;
  let page: HTMLElement;
  let box: Box;
  let sections: MenuItemDefinitionDto[] = [];
  let menu: MenuItemConfigEntryDto[] = [];

  beforeEach(async () => {
    [sections, menu] = [[], []];
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
    TestBed.configureTestingModule({
      providers: provideApp(),
    });
    TestBed.inject(TextService).choose('de');
    box = new Box();
    await box.loginAs('lisa');
  });

  afterEach(() => vi.useRealTimers());

  async function show(
    stays: Partial<StayDto>[],
    devices: Partial<DeviceDto>[] = [],
    rooms: RoomDto[] = [{ id: 1, code: '1', displayName: 'Dachstudio' }],
    timezone = 'Europe/Berlin',
    property: object = PROPERTY,
  ): Promise<void> {
    fixture = TestBed.createComponent(OverviewComponent);
    page = fixture.nativeElement;
    fixture.detectChanges();
    await answer(stays, devices, rooms, timezone, property);
  }

  async function answer(
    stays: Partial<StayDto>[],
    devices: Partial<DeviceDto>[],
    rooms: RoomDto[],
    timezone: string,
    property: object = PROPERTY,
  ): Promise<void> {
    box.answer(
      await box.request('GET', '/api/manager/stays'),
      stays.map((stay, index) => ({ id: index + 1, roomId: 1, status: 'BOOKED', ...stay })),
    );
    box.answer(
      await box.request('GET', '/api/manager/devices'),
      devices.map((device, id) => ({ id, roomId: 1, name: 'Tablet', createdAt: NOW, ...device })),
    );
    box.answer(await box.request('GET', '/api/manager/menu/catalogue'), sections);
    box.answer(await box.request('GET', '/api/manager/menu-config'), menu);
    box.answer(await box.request('GET', '/api/manager/property'), { ...property, timezone });
    box.answer(await box.request('GET', '/api/manager/rooms'), rooms);
    box.answer(await box.request('GET', '/api/manager/onboarding'), {
      state: 'finished',
      steps: {},
    });
    await shown();
  }

  const shown = () => box.settled(fixture);

  function texts(selector: string): string[] {
    return [...page.querySelectorAll(selector)].map((element) =>
      element.textContent!.replace(/\s+/g, ' ').trim(),
    );
  }

  const jonas = {
    displayName: 'Jonas Weber',
    checkIn: '2026-12-22T14:00:00Z',
    checkOut: '2026-12-25T11:00:00Z',
  };
  const anna = {
    displayName: 'Anna Hofmann',
    checkIn: '2026-12-25T14:00:00Z',
    checkOut: '2026-12-27T10:00:00Z',
  };

  it('shows who is here, who follows and what happens today', async () => {
    await show([anna, jonas]);

    expect(page.querySelector('h1')?.textContent).toBe('Freitag, 25. Dezember');
    expect(texts('.event__time')).toEqual(['12:00', '15:00']);
    expect(texts('.event strong')).toEqual(['Abreise', 'Anreise']);
    expect(texts('.event__guest')).toEqual(['Jonas Weber', 'Anna Hofmann']);
    expect(texts('.room__guest')).toEqual(['Jonas Weber']);
    expect(texts('.room__until')).toEqual(['Abreise heute, 12:00']);
    expect(texts('.room__next')).toEqual(['Danach: Anna Hofmann ab heute, 15:00']);
  });

  it('leads to the stays, and to a new one where there is none', async () => {
    await show(
      [anna, jonas],
      [],
      [
        { id: 1, code: '1', displayName: 'Dachstudio' },
        { id: 2, code: '2', displayName: 'Scheune' },
      ],
    );
    const links = (selector: string) =>
      [...page.querySelectorAll(selector)].map((link) => link.getAttribute('href'));

    expect(links('.head a')).toEqual(['/rooms/pair', '/stays/new']);
    expect(links('.event a')).toEqual(['/stays/2', '/stays/1']);
    expect(links('.room a')).toEqual(['/stays/2', '/stays/new?room=2']);
  });

  it('counts the day at the property as today', async () => {
    await show([anna], [], undefined, 'Pacific/Auckland');

    // there it is 23:30, and Anna arrives after midnight
    expect(texts('.event')).toEqual([]);
    expect(texts('.room__until')).toEqual(['bis Sa, 26.12.']);
  });

  it('ignores cancelled stays', async () => {
    await show([{ ...jonas, status: 'CANCELLED' }]);

    expect(texts('.event')).toEqual([]);
    expect(texts('.room__guest')).toEqual(['Frei']);
    expect(texts('.room__until')).toEqual(['kein Aufenthalt geplant']);
  });

  it('shows a stay without departure as such', async () => {
    await show([{ ...jonas, checkOut: '9999-12-31T00:00:00Z' }]);

    expect(texts('.room__until')).toEqual(['ohne Abreise']);
    expect(texts('.room__next')).toEqual([]);
  });

  it('names the screens that do not report', async () => {
    const rooms = [
      { id: 1, code: '1', displayName: 'Dachstudio' },
      { id: 2, code: '2', displayName: 'Scheune' },
      { id: 3, code: '3', displayName: 'Kutscherhaus' },
    ];
    await show(
      [],
      [
        { roomId: 1, lastSeenAt: '2026-12-25T10:28:00Z' },
        { roomId: 2, lastSeenAt: '2026-12-23T20:14:00Z' },
        { roomId: 2, lastSeenAt: '2026-12-20T20:14:00Z', revokedAt: '2026-12-21T08:00:00Z' },
      ],
      rooms,
    );

    expect(texts('.notice--warning span')).toEqual([
      'Der Bildschirm in Scheune hat sich seit Mi, 23.12., 21:14 nicht gemeldet. Prüfe Strom und WLAN.',
    ]);
    expect(page.querySelector('.notice--warning a')?.getAttribute('href')).toBe('/rooms#room-2');
    expect(texts('.room__screen')).toEqual([
      'Bildschirm an',
      'Nicht erreichbar',
      'Kein Bildschirm',
    ]);
  });

  it('says what is left to set up and leads there', async () => {
    const setup = () => [
      texts('.setup span')[0],
      page.querySelector('.setup a')?.getAttribute('href'),
    ];
    await show([], [], []);
    expect(setup()).toEqual(['Es ist noch kein Zimmer angelegt.', '/rooms/new']);

    const rooms = [
      { id: 1, code: '1', displayName: 'Dachstudio' },
      { id: 2, code: '2', displayName: 'Scheune' },
    ];
    await show([], [{ roomId: 1 }, { roomId: 2, revokedAt: NOW }], rooms);
    expect(setup()).toEqual([
      'In Scheune ist noch kein Bildschirm gekoppelt.',
      '/rooms/pair?room=2',
    ]);

    await show([], [], rooms);
    expect(setup()).toEqual(['Noch ohne Bildschirm: Dachstudio, Scheune.', '/rooms/pair']);

    await show([], [{ roomId: 1 }, { roomId: 2 }], rooms);
    expect(page.querySelector('.setup')).toBeNull();
  });

  it('judges the screens by the clock of the box', async () => {
    box.ahead = -60 * 60_000;
    await box.loginAs('lisa');
    await show([], [{ createdAt: '2026-12-01T10:00:00Z', lastSeenAt: '2026-12-25T09:29:00Z' }]);

    expect(texts('.notice--warning')).toEqual([]);
  });

  it('offers to try again when the box cannot be reached', async () => {
    fixture = TestBed.createComponent(OverviewComponent);
    page = fixture.nativeElement;
    fixture.detectChanges();
    (await box.request('GET', '/api/manager/stays')).error(new ProgressEvent('error'));
    await shown();
    expect(texts('[role=alert]')[0]).toContain('Die Box ist nicht erreichbar.');

    // the others of the first attempt
    for (const url of ['devices', 'menu/catalogue', 'menu-config', 'property', 'rooms']) {
      (await box.request('GET', `/api/manager/${url}`)).error(new ProgressEvent('error'));
    }
    await shown();
    page.querySelector('button')!.click();
    await answer([jonas], [], [{ id: 1, code: '1', displayName: 'Dachstudio' }], 'Europe/Berlin');

    expect(texts('[role=alert]')).toEqual([]);
    expect(texts('.room__guest')).toEqual(['Jonas Weber']);
  });

  it('names the sections that guests have in their menu and find empty', async () => {
    sections = [
      section('home', 'Home', 0),
      section('info', 'Info', 1, 'missing'),
      section('wlan', 'WLAN', 2, 'missing'),
      section('transit', 'Abfahrten', 3, 'missing'),
      section('weather', 'Wetter', 4),
      section('smart-home', 'Smart Home', 5, 'placeholder'),
    ];
    menu = [{ menuItemKey: 'transit', enabled: false }];
    const setup = () => [...page.querySelectorAll('.setup a')].map((a) => a.getAttribute('href'));

    await show([], [{ lastSeenAt: NOW }]);
    expect(setup()).toEqual(['/sections/wlan', '/sections/info']);
    expect(texts('.setup > span')[1]).toContain('Hausinfos ist im Menü, aber noch leer');

    // a room comes first
    await show([], [], []);
    expect(setup()).toEqual(['/rooms/new']);
  });

  describe('what is missing on the guest screen', () => {
    const NO_IMAGES = { ...PROPERTY, logoAssetId: null, artworkAssetId: null };
    const ROOM = { id: 1, code: '1', displayName: 'Dachstudio' };
    const TABLET = { lastSeenAt: NOW };
    const hints = () => texts('.setup > span');

    async function showProperty(property: object, rooms: RoomDto[]): Promise<void> {
      await show([], [TABLET], rooms, 'Europe/Berlin', property);
    }

    it('is named with the way there', async () => {
      const room = { ...ROOM, artworkAssetId: null } as unknown as RoomDto; // as the box answers
      await showProperty({ ...NO_IMAGES, headline: { de: 'Hallo!' } }, [room]);
      expect(hints()).toEqual([
        'Dem Gästebildschirm fehlt noch: Logo, Hausbild, Texte auf Englisch.',
      ]);
      expect(page.querySelector('.setup a')?.getAttribute('href')).toBe('/greeting?language=en');
    });

    it('is not a picture that every room has, nor a text in a language nobody can choose', async () => {
      await showProperty(
        {
          ...PROPERTY,
          artworkAssetId: null,
          languages: [PROPERTY.languages[0]],
          headline: { de: 'Hallo!' },
        },
        [{ ...ROOM, artworkAssetId: 7 }],
      );
      expect(hints()).toEqual([]);
    });
  });
});
