import { TestBed } from '@angular/core/testing';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TextService } from '../i18n/text.service';
import { Box, PROPERTY, provideApp, tokenOf } from '../../testing/box';
import { Panel, textsOf } from '../../testing/panel';
import { answerRooms } from '../../testing/rooms-page';

const IMAGES = '/api/manager/assets';
const ROOM = { id: 1, code: '1', displayName: 'Dachstudio' };
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46];
const HEIC = [0, 0, 0, 0x18, ...new TextEncoder().encode('ftypheic')];

/** In the editor of a room, where it opens over a panel. */
describe('picking an image', () => {
  let box: Box;
  let panel: Panel;

  beforeEach(async () => {
    vi.stubGlobal(
      'URL',
      Object.assign(URL, {
        createObjectURL: (image: Blob) => `blob:${image.size}`,
        revokeObjectURL: () => undefined,
      }),
    );
    TestBed.configureTestingModule({ providers: provideApp() });
    TestBed.inject(TextService).choose('de');
    box = new Box();
    await box.loginAs('lisa');
    const harness = await RouterTestingHarness.create();
    panel = new Panel(harness, box, 'look');
    await harness.navigateByUrl('/rooms/1/look');
    box.answer(await box.request('GET', '/api/manager/devices'), []);
    await answerRooms(box, [ROOM], { property: { ...PROPERTY, artworkAssetId: undefined } });
    box.answer(await box.request('GET', '/api/manager/rooms/1'), ROOM);
    await panel.settled();
    await panel.press('Eigenes Bild wählen');
    box.answer(await box.request('GET', IMAGES), [
      { id: 9, name: 'Garten.jpg', kind: 'ARTWORK', uses: [] },
      { id: 8, name: 'Logo.png', kind: 'LOGO', uses: [] },
    ]);
    await panel.settled();
  });

  afterEach(() => vi.unstubAllGlobals());

  async function upload(name: string, bytes: number[], size = bytes.length): Promise<void> {
    const file = new File([new Uint8Array(bytes)], name, { type: 'image/jpeg' });
    Object.defineProperty(file, 'size', { value: size });
    const input = document.querySelector<HTMLInputElement>('app-image-picker input[type=file]')!;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    await panel.settled();
  }

  const alert = () => textsOf('app-image-picker [role=alert]')[0];
  const isOpen = () => document.querySelector('app-image-picker') !== null;

  it('shows those for the same purpose, with the token and never by an address', async () => {
    expect(textsOf('app-image-picker .image__name')).toEqual(['Garten.jpg']);
    const request = await box.request('GET', `${IMAGES}/9/thumbnail`);
    expect(tokenOf(request)).toBe('Bearer token-1');
    expect(request.request.urlWithParams).not.toContain('token');
    box.answer(request, new Blob(['1234']));
    await panel.settled();
    expect(document.querySelector('app-image-picker img')?.getAttribute('src')).toBe('blob:4');
  });

  it('saves the picked one with the room', async () => {
    await panel.press('Garten.jpg');
    expect(isOpen()).toBe(false);
    await panel.press('Speichern');
    const { body } = (await box.request('PUT', '/api/manager/rooms/1')).request;
    expect(body.artworkAssetId).toBe(9);
  });

  it('uploads one and takes it at once', async () => {
    await upload('Haus am See.jpg', JPEG);
    expect(textsOf('app-image-picker [role=status]')).toEqual(['Wird hochgeladen …']);
    const request = await box.request('POST', IMAGES);
    expect(request.request.headers.get('Content-Type')).toBe('image/jpeg');
    expect(request.request.urlWithParams).toBe(`${IMAGES}?kind=ARTWORK&name=Haus%20am%20See.jpg`);
    box.answer(request, { id: 10 });
    await panel.settled();

    expect(isOpen()).toBe(false);
    await panel.press('Speichern');
    const { body } = (await box.request('PUT', '/api/manager/rooms/1')).request;
    expect(body.artworkAssetId).toBe(10);
  });

  it('says what to do with a HEIC photo, also when its name claims something else', async () => {
    await upload('IMG_0001.jpg', HEIC);
    expect(alert()).toContain('Format HEIC');
    expect(box.open(IMAGES)).toBe(0);
    expect(isOpen()).toBe(true);
  });

  it('names a file of another kind, one that is too large and one the box cannot read', async () => {
    await upload('Vertrag.pdf', [...new TextEncoder().encode('%PDF-1.7 ....')]);
    expect(alert()).toContain('als JPEG oder PNG');

    // no browser here to make it smaller
    await upload('Panorama.jpg', JPEG, 10 * 1024 * 1024 + 1);
    expect(alert()).toContain('größer als 10 MB');
    expect(box.open(IMAGES)).toBe(0);

    await upload('halb.jpg', JPEG);
    box.refuse(await box.request('POST', IMAGES), 400, 'undecodable-image');
    await panel.settled();
    expect(alert()).toContain('beschädigt');
  });
});
