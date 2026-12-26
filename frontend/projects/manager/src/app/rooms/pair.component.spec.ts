import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type { DeviceDto, RoomDto } from '@gxp/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TextService } from '../core/i18n/text.service';
import { Box, provideApp } from '../testing/box';
import { Panel, textsOf } from '../testing/panel';
import { answerRooms } from '../testing/rooms-page';

const NOW = '2026-12-25T10:30:00Z';
const DEVICES = '/api/manager/devices';
const PAIRINGS = '/api/manager/pairings';
const ROOMS = [
  { id: 1, code: '1', displayName: 'Dachstudio' },
  { id: 2, code: '2', displayName: 'Scheune' },
];
const OLD: DeviceDto = {
  id: 3,
  name: 'Tablet',
  roomId: 2,
  roomCode: '2',
  createdAt: NOW,
  lastSeenAt: NOW,
};
const NEW: DeviceDto = { ...OLD, id: 4 };

describe('PairComponent', () => {
  let harness: RouterTestingHarness;
  let box: Box;
  let panel: Panel;

  beforeEach(async () => {
    // the pauses between the checks run on intervals
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date(NOW) });
    TestBed.configureTestingModule({ providers: provideApp() });
    TestBed.inject(TextService).choose('de');
    box = new Box();
    await box.loginAs('lisa');
    harness = await RouterTestingHarness.create();
    panel = new Panel(harness, box, 'pair');
  });

  afterEach(() => vi.useRealTimers());

  async function open(
    devices: DeviceDto[] = [],
    rooms: RoomDto[] = ROOMS,
    address = '/rooms/pair?room=2',
  ): Promise<void> {
    await harness.navigateByUrl(address);
    // the list behind and the panel
    box.answer(await box.request('GET', DEVICES), devices);
    box.answer(await box.request('GET', DEVICES), devices);
    await answerRooms(box, rooms);
    await panel.settled();
  }

  async function answerDevices(devices: DeviceDto[]): Promise<void> {
    box.answer(await box.request('GET', DEVICES), devices);
    await panel.settled();
  }

  /** Up to the first check, which is left open. */
  async function confirm(code: string, before: DeviceDto[] = []): Promise<void> {
    panel.type('code', code);
    await panel.press('Koppeln');
    await answerDevices(before);
    box.answer(await box.request('POST', PAIRINGS), null);
    await panel.settled();
  }

  const step = () => textsOf('#pair-step')[0];

  it('waits until the new screen has reported, not only been made', async () => {
    await open([OLD]);
    expect(textsOf('.notice--info')).toEqual([
      'In Scheune ist schon „Tablet“ gekoppelt. Der Bildschirm bleibt gekoppelt, bis du ihn sperrst.',
    ]);
    panel.type('code', 'k7m4 qx2p');
    await panel.press('Koppeln');
    await answerDevices([OLD]);
    const request = await box.request('POST', PAIRINGS);
    expect(request.request.body).toEqual({ code: 'k7m4 qx2p', roomId: 2, deviceName: 'Tablet' });
    box.answer(request, null);
    await panel.settled();
    expect(step()).toContain('Warte auf das Tablet …');

    // one of the same name is there already
    await answerDevices([OLD]);
    expect(box.open(DEVICES)).toBe(0);
    vi.advanceTimersByTime(2_000);
    await answerDevices([OLD, { ...NEW, lastSeenAt: undefined }]);
    expect(step()).toContain('Warte auf das Tablet …');
    vi.advanceTimersByTime(2_000);
    await answerDevices([OLD, NEW]);
    expect(step()).toBe('„Tablet“ ist gekoppelt und zeigt jetzt Scheune.');

    vi.advanceTimersByTime(10_000);
    await panel.settled();
    expect(box.open(DEVICES)).toBe(0);
    await panel.press('Fertig');
    expect(panel.question()).toBeUndefined();
    expect(TestBed.inject(Router).url).toBe('/rooms');
  });

  it('stops asking after a minute and says what to do', async () => {
    await open();
    await confirm('K7M4QX2P');
    await answerDevices([]);
    vi.setSystemTime(Date.now() + 59_000);
    vi.advanceTimersByTime(2_000);
    await answerDevices([]);

    expect(step()).toContain('Das Tablet hat sich nicht gemeldet.');
    expect(step()).toContain('Steht dort ein neuer Code, gib ihn ein.');
    vi.advanceTimersByTime(10_000);
    await panel.settled();
    expect(box.open(DEVICES)).toBe(0);

    await panel.press('Weiter warten');
    await answerDevices([NEW]);
    expect(step()).toContain('ist gekoppelt');
  });

  it('keeps room and name for another code, but not the old code', async () => {
    await open();
    panel.type('name', 'Tablet Flur');
    await confirm('K7M4QX2P');
    vi.setSystemTime(Date.now() + 60_000);
    await answerDevices([]);
    await panel.press('Neuen Code eingeben');

    expect(document.activeElement?.id).toBe('pair-code');
    expect(panel.field('code').value).toBe('');
    expect(panel.field('name').value).toBe('Tablet Flur');
  });

  it('keeps waiting while the box cannot be reached, and says so in the end', async () => {
    await open();
    await confirm('K7M4QX2P');
    (await box.request('GET', DEVICES)).error(new ProgressEvent('error'));
    await panel.settled();
    expect(step()).toContain('Warte auf das Tablet …');

    vi.setSystemTime(Date.now() + 60_000);
    vi.advanceTimersByTime(2_000);
    (await box.request('GET', DEVICES)).error(new ProgressEvent('error'));
    await panel.settled();
    expect(step()).toContain('Die Box ist nicht erreichbar.');
    expect(step()).not.toContain('Das Tablet hat sich nicht gemeldet.');
  });

  it('stops asking when it is closed', async () => {
    await open();
    await confirm('K7M4QX2P');
    await answerDevices([]);
    await panel.press('Schließen');
    // the list behind
    await answerDevices([]);
    await box.answerHouse(ROOMS);
    vi.advanceTimersByTime(10_000);
    await panel.settled();

    expect(box.open(DEVICES)).toBe(0);
  });

  it('says what is wrong with a code', async () => {
    await open();
    for (const [status, code, text] of [
      [404, 'pairing-not-found', 'Diesen Code gibt es nicht.'],
      [404, 'pairing-expired', 'Dieser Code ist abgelaufen.'],
      [409, 'pairing-already-confirmed', 'Dieser Code wurde schon benutzt.'],
    ] as const) {
      panel.type('code', 'K7M4QX2P');
      await panel.press('Koppeln');
      await answerDevices([]);
      box.refuse(await box.request('POST', PAIRINGS), status, code);
      await panel.settled();

      expect(panel.problems()['code']).toContain(text);
      expect(panel.field('code').value).toBe('K7M4QX2P');
      expect(document.activeElement?.id).toBe('pair-code');
    }
  });

  it('names what is missing before it asks the box', async () => {
    await open([], ROOMS, '/rooms/pair');
    panel.type('name', '');
    await panel.press('Koppeln');

    expect(panel.problems()).toEqual({
      code: 'Gib den Code ein, der auf dem Tablet steht.',
      roomId: 'Wähle ein Zimmer.',
      name: 'Gib einen Namen ein.',
    });
    expect(box.open(DEVICES)).toBe(0);
  });

  it('leads to a new room where there is none', async () => {
    await open([], []);

    expect(document.querySelector('.panel__body a')?.getAttribute('href')).toBe('/rooms/new');
    expect(document.querySelector('.panel button[type=submit]')).toBeNull();
  });

  it('puts the code neither into the address nor into the storage of the browser', async () => {
    await open();
    await confirm('K7M4QX2P');

    const kept = JSON.stringify({ ...localStorage, ...sessionStorage });
    expect(kept + TestBed.inject(Router).url).not.toContain('K7M4QX2P');
  });
});
