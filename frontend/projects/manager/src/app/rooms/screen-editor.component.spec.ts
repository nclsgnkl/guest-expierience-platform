import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type { DeviceDto } from '@gxp/api-client';
import { beforeEach, describe, expect, it } from 'vitest';

import { TextService } from '../core/i18n/text.service';
import { Box, provideApp } from '../testing/box';
import { Panel, textsOf } from '../testing/panel';

const DEVICES = '/api/manager/devices';
const TABLET: DeviceDto = {
  id: 3,
  name: 'Tablet',
  roomId: 1,
  roomCode: '1',
  createdAt: '2026-12-01T10:00:00Z',
};

describe('ScreenEditorComponent', () => {
  let harness: RouterTestingHarness;
  let box: Box;
  let panel: Panel;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideApp() });
    TestBed.inject(TextService).choose('de');
    box = new Box();
    await box.loginAs('lisa');
    harness = await RouterTestingHarness.create();
    panel = new Panel(harness, box, 'screen');
  });

  async function open(screen = TABLET): Promise<void> {
    await harness.navigateByUrl('/rooms/screens/3');
    box.answer(await box.request('GET', DEVICES), [screen]);
    await box.answerHouse([{ id: 1, code: '1', displayName: 'Dachstudio' }]);
    box.answer(await box.request('GET', `${DEVICES}/3`), screen, { ETag: '"v1"' });
    await panel.settled();
  }

  it('renames a screen, against the version that was read', async () => {
    await open();
    expect(textsOf('.panel .room')).toEqual(['Dachstudio']);
    panel.type('name', ' Tablet Flur ');
    await panel.press('Speichern');

    const request = await box.request('PUT', `${DEVICES}/3`);
    expect(request.request.headers.get('If-Match')).toBe('"v1"');
    expect(request.request.body).toEqual({ name: 'Tablet Flur' });
    box.answer(request, TABLET);
    await panel.settled();
    expect(TestBed.inject(Router).url).toBe('/rooms');
  });

  it('stays open for what is entered while it is saving', async () => {
    await open();
    panel.type('name', 'Eins');
    await panel.press('Speichern');
    const saving = await box.request('PUT', `${DEVICES}/3`);
    panel.type('name', 'Zwei');
    const stored = { ...TABLET, name: 'Eins' };
    box.answer(saving, stored, { ETag: '"v2"' });
    await panel.settled();
    expect(panel.alert()).toContain('Gespeichert, bis auf das');
    expect(panel.field('name').value).toBe('Zwei');

    await panel.press('Speichern');
    const again = await box.request('PUT', `${DEVICES}/3`);
    expect(again.request.headers.get('If-Match')).toBe('"v2"');
    expect(JSON.stringify(again.request.body)).toContain('Zwei');
  });

  it('keeps the name when it is empty or somebody else was faster', async () => {
    await open();
    panel.type('name', ' ');
    await panel.press('Speichern');
    expect(panel.problems()).toEqual({ name: 'Gib einen Namen ein.' });

    panel.type('name', 'Tablet Flur');
    await panel.press('Speichern');
    box.refuse(await box.request('PUT', `${DEVICES}/3`), 412, 'changed-meanwhile');
    await panel.settled();
    expect(panel.alert()).toContain('Jemand anderes hat diesen Bildschirm inzwischen umbenannt.');
    expect(panel.field('name').value).toBe('Tablet Flur');
  });

  it('revokes only after a question that says what happens', async () => {
    await open();
    await panel.press('Sperren');
    expect(panel.question()).toBe('„Tablet“ sperren?');
    expect(document.querySelector('app-confirm')?.textContent).toContain('Dachstudio');
    await panel.press('Abbrechen');
    expect(box.open(`${DEVICES}/3/revoke`)).toBe(0);

    await panel.press('Sperren');
    await panel.press('Sperren');
    box.answer(await box.request('POST', `${DEVICES}/3/revoke`), null);
    await panel.settled();
    expect(TestBed.inject(Router).url).toBe('/rooms');
  });

  it('says that a screen was revoked already', async () => {
    await open({ ...TABLET, revokedAt: '2026-12-24T10:00:00Z' });

    expect(panel.alert()).toBe('Diesen Bildschirm gibt es nicht mehr, oder er ist gesperrt.');
    expect(panel.field('name')).toBeNull();
  });
});
