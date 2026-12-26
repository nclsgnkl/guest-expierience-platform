import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type { RoomDto } from '@gxp/api-client';
import { beforeEach, describe, expect, it } from 'vitest';

import { TextService } from '../core/i18n/text.service';
import { Box, PROPERTY, provideApp } from '../testing/box';
import { Panel } from '../testing/panel';
import { answerRooms } from '../testing/rooms-page';

const URL = '/api/manager/rooms/1';
const ROOM: RoomDto = {
  id: 1,
  code: '1',
  displayName: 'Dachstudio',
  artworkAssetId: 12,
  defaultLanguage: 'en',
};

describe('RoomLookComponent', () => {
  let harness: RouterTestingHarness;
  let box: Box;
  let panel: Panel;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideApp() });
    TestBed.inject(TextService).choose('de');
    box = new Box();
    await box.loginAs('lisa');
    harness = await RouterTestingHarness.create();
    panel = new Panel(harness, box, 'look');
  });

  async function open(property: object = PROPERTY): Promise<void> {
    await harness.navigateByUrl('/rooms/1/look');
    box.answer(await box.request('GET', '/api/manager/devices'), []);
    await answerRooms(box, [ROOM], { property });
    box.answer(await box.request('GET', URL), ROOM, { ETag: '"v1"' });
    await panel.settled();
  }

  it('sends what it does not show unchanged, against the version that was read', async () => {
    await open();
    expect(panel.options('language')).toEqual(['Wie im Haus (Deutsch)', 'Deutsch', 'Englisch']);
    await panel.choose('language', 'Wie im Haus (Deutsch)');
    await panel.choose('appearance', 'Dunkel');
    await panel.press('Speichern');

    const request = await box.request('PUT', URL);
    expect(request.request.headers.get('If-Match')).toBe('"v1"');
    expect(request.request.body).toEqual({
      ...ROOM,
      defaultLanguage: undefined,
      defaultAppearance: 'dark',
    });
    box.answer(request, ROOM);
    await panel.settled();
    expect(TestBed.inject(Router).url).toBe('/rooms');
  });

  it('stays open for what is chosen while it is saving', async () => {
    await open();
    await panel.choose('appearance', 'Dunkel');
    await panel.press('Speichern');
    const saving = await box.request('PUT', URL);
    await panel.choose('language', 'Deutsch');
    box.answer(saving, { ...ROOM, defaultAppearance: 'dark' }, { ETag: '"v2"' });
    await panel.settled();
    expect(panel.alert()).toContain('Gespeichert, bis auf das');

    await panel.press('Speichern');
    const { headers, body } = (await box.request('PUT', URL)).request;
    expect(headers.get('If-Match')).toBe('"v2"');
    expect(body).toEqual({ ...ROOM, defaultAppearance: 'dark', defaultLanguage: 'de' });
  });

  it('drops a start value that the property no longer offers, instead of failing', async () => {
    await open({ ...PROPERTY, languages: [{ code: 'de' }] });
    expect(panel.field('language').value).toBe('');
    await panel.choose('appearance', 'Dunkel');
    await panel.press('Speichern');

    const { body } = (await box.request('PUT', URL)).request;
    expect(body.defaultLanguage).toBeUndefined();
    expect(body.artworkAssetId).toBe(12);
  });

  it('names what is gone at its field, and overwrites nothing that somebody else saved', async () => {
    await open();
    await panel.choose('appearance', 'Dunkel');
    await panel.press('Speichern');
    box.refuse(await box.request('PUT', URL), 400, 'unknown-asset', {}, [
      { field: 'artworkAssetId' },
    ]);
    await panel.settled();
    expect(document.getElementById('look-artwork-note')!.textContent).toContain(
      'Dieses Bild gibt es nicht mehr.',
    );

    await panel.press('Speichern');
    box.refuse(await box.request('PUT', URL), 412, 'changed-meanwhile');
    await panel.settled();
    expect(panel.alert()).toContain('Jemand anderes');
  });
});
