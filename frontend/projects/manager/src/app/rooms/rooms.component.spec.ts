import { TestBed } from '@angular/core/testing';
import { RouterTestingHarness } from '@angular/router/testing';
import type { DeviceDto } from '@gxp/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TextService } from '../core/i18n/text.service';
import { Box, provideApp } from '../testing/box';
import { textsOf } from '../testing/panel';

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
    rooms = ROOMS,
    address = '/rooms',
  ): Promise<void> {
    await harness.navigateByUrl(address);
    box.answer(
      await box.request('GET', DEVICES),
      devices.map((device, index) => ({ id: index + 1, roomId: 1, createdAt: NOW, ...device })),
    );
    await box.answerHouse(rooms);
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
});
