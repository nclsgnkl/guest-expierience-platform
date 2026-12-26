import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type { DeviceDto, RoomDto, StayDto } from '@gxp/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TextService } from '../core/i18n/text.service';
import { Box, provideApp } from '../testing/box';
import { Panel, textsOf } from '../testing/panel';
import { answerRooms } from '../testing/rooms-page';

const NOW = '2026-12-25T10:30:00Z';
const ROOM_LIST = '/api/manager/rooms';
const DEVICES = '/api/manager/devices';
const STAYS = '/api/manager/stays';
const DACHSTUDIO: RoomDto = {
  id: 1,
  code: '1',
  displayName: 'Dachstudio',
  artworkAssetId: 12,
  defaultLanguage: 'en',
};
const ANNA: StayDto = {
  id: 7,
  roomId: 1,
  displayName: 'Anna Hofmann',
  checkIn: '2026-12-24T14:00:00Z',
  checkOut: '2026-12-29T10:00:00Z',
  status: 'BOOKED',
};
const TABLET: DeviceDto = { id: 3, name: 'Tablet', roomId: 1, roomCode: '1', createdAt: NOW };

describe('RoomEditorComponent', () => {
  let harness: RouterTestingHarness;
  let box: Box;
  let panel: Panel;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
    TestBed.configureTestingModule({ providers: provideApp() });
    TestBed.inject(TextService).choose('de');
    box = new Box();
    await box.loginAs('lisa');
    harness = await RouterTestingHarness.create();
    panel = new Panel(harness, box, 'room');
  });

  afterEach(() => vi.useRealTimers());

  async function openNew(rooms: RoomDto[]): Promise<void> {
    await harness.navigateByUrl('/rooms/new');
    box.answer(await box.request('GET', DEVICES), []);
    await answerRooms(box, rooms);
    await panel.settled();
  }

  async function open(room = DACHSTUDIO): Promise<void> {
    await harness.navigateByUrl(`/rooms/${room.id}`);
    box.answer(await box.request('GET', DEVICES), []);
    await box.answerHouse([room]);
    box.answer(await box.request('GET', `${ROOM_LIST}/${room.id}`), room, { ETag: '"v1"' });
    await panel.settled();
  }

  async function answerBlockers(stays: StayDto[], devices: DeviceDto[]): Promise<void> {
    box.answer(await box.request('GET', STAYS), stays);
    box.answer(await box.request('GET', DEVICES), devices);
    await panel.settled();
  }

  it('creates a room and suggests a code that is free', async () => {
    await openNew([DACHSTUDIO, { id: 2, code: '3', displayName: 'Scheune' }]);
    expect(panel.field('code').value).toBe('2');

    panel.type('name', ' Kutscherhaus ');
    await panel.press('Anlegen');
    const request = await box.request('POST', ROOM_LIST);
    expect(request.request.body).toEqual({
      displayName: 'Kutscherhaus',
      code: '2',
    });
    box.answer(request, { ...request.request.body, id: 5 });
    await panel.settled();

    expect(TestBed.inject(Router).url).toBe('/rooms');
    // the list behind reads again
    expect(box.open(DEVICES)).toBe(1);
  });

  it('sends what it does not show unchanged, against the version that was read', async () => {
    await open();
    panel.type('name', 'Studio');
    await panel.press('Speichern');

    const request = await box.request('PUT', `${ROOM_LIST}/1`);
    expect(request.request.headers.get('If-Match')).toBe('"v1"');
    expect(request.request.body).toEqual({ ...DACHSTUDIO, displayName: 'Studio' });
  });

  it('stays open for what is entered while it is saving', async () => {
    await open();
    panel.type('name', 'Eins');
    await panel.press('Speichern');
    const saving = await box.request('PUT', `${ROOM_LIST}/1`);
    panel.type('name', 'Zwei');
    const stored = { ...DACHSTUDIO, displayName: 'Eins' };
    box.answer(saving, stored, { ETag: '"v2"' });
    await panel.settled();
    expect(panel.alert()).toContain('Gespeichert, bis auf das');
    expect(panel.field('name').value).toBe('Zwei');

    await panel.press('Speichern');
    const again = await box.request('PUT', `${ROOM_LIST}/1`);
    expect(again.request.headers.get('If-Match')).toBe('"v2"');
    expect(JSON.stringify(again.request.body)).toContain('Zwei');
  });

  it('names what is missing or taken at its field', async () => {
    await open();
    panel.type('name', ' ');
    panel.type('code', '');
    await panel.press('Speichern');
    expect(panel.problems()).toEqual({
      name: 'Gib einen Namen ein.',
      code: 'Gib ein Kürzel ein.',
    });
    expect(document.activeElement?.id).toBe('room-name');

    panel.type('name', 'Dachstudio');
    panel.type('code', '2');
    await panel.press('Speichern');
    box.refuse(await box.request('PUT', `${ROOM_LIST}/1`), 409, 'room-code-exists', {}, [
      { field: 'code' },
    ]);
    await panel.settled();
    expect(panel.problems()).toEqual({ code: 'Dieses Kürzel hat schon ein anderes Zimmer.' });
    expect(panel.field('code').value).toBe('2');
  });

  it('overwrites nothing that somebody else saved, and loads that on request', async () => {
    await open();
    panel.type('name', 'Studio');
    await panel.press('Speichern');
    box.refuse(await box.request('PUT', `${ROOM_LIST}/1`), 412, 'changed-meanwhile');
    await panel.settled();
    expect(panel.alert()).toContain('Jemand anderes hat dieses Zimmer inzwischen geändert.');
    expect(panel.field('name').value).toBe('Studio');

    await panel.press('Neuen Stand laden');
    const renamed = { ...DACHSTUDIO, displayName: 'Oben' };
    await box.answerHouse([renamed]);
    box.answer(await box.request('GET', `${ROOM_LIST}/1`), renamed, { ETag: '"v2"' });
    await panel.settled();
    expect(panel.field('name').value).toBe('Oben');
    expect(panel.alert()).toBe('');
  });

  it('names and links what keeps the room from being deleted, before it asks', async () => {
    await open();
    await panel.press('Löschen');
    await answerBlockers(
      [ANNA, { ...ANNA, id: 8, checkOut: '9999-12-31T00:00:00Z', status: 'CANCELLED' }],
      [
        TABLET,
        { ...TABLET, id: 4, name: 'alt', revokedAt: NOW },
        { ...TABLET, id: 5, name: 'woanders', roomId: 2 },
      ],
    );

    expect(panel.question()).toBeUndefined();
    expect(box.open(`${ROOM_LIST}/1`)).toBe(0);
    expect(textsOf('.blocked a')).toEqual([
      'Anna Hofmann, Do, 24.12. bis Di, 29.12.',
      'Anna Hofmann, Do, 24.12., ohne Abreise, Storniert',
      'Tablet',
    ]);
    expect(
      [...document.querySelectorAll('.blocked a')].map((link) => link.getAttribute('href')),
    ).toEqual(['/stays/7', '/stays/8', '/rooms/screens/3']);
  });

  it('deletes an empty room after a question', async () => {
    await open();
    await panel.press('Löschen');
    await answerBlockers([], []);
    expect(panel.question()).toBe('Dachstudio löschen?');
    await panel.press('Löschen');
    box.answer(await box.request('DELETE', `${ROOM_LIST}/1`), null);
    await panel.settled();

    expect(TestBed.inject(Router).url).toBe('/rooms');
  });

  it('names what was added to the room while it asked', async () => {
    await open();
    await panel.press('Löschen');
    await answerBlockers([], []);
    await panel.press('Löschen');
    box.refuse(await box.request('DELETE', `${ROOM_LIST}/1`), 409, 'room-has-stays');
    await answerBlockers([ANNA], []);

    expect(textsOf('.blocked a')).toEqual(['Anna Hofmann, Do, 24.12. bis Di, 29.12.']);
    expect(TestBed.inject(Router).url).toBe('/rooms/1');
  });

  it('asks before it throws away what is not saved', async () => {
    await open();
    panel.type('name', 'Studio');
    await panel.press('Abbrechen');

    expect(panel.question()).toBe('Änderungen verwerfen?');
  });
});
