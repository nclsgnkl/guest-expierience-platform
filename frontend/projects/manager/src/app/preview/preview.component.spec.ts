import { TestBed } from '@angular/core/testing';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TextService } from '../core/i18n/text.service';
import { SessionService } from '../core/session/session.service';
import { Box, PROPERTY, provideApp, tokenOf } from '../testing/box';
import { answerRooms } from '../testing/rooms-page';
import { textsOf } from '../testing/panel';

const ROOMS = [
  { id: 1, code: '1', displayName: 'Dachstudio' },
  { id: 2, code: '2', displayName: 'Scheune' },
];
const START = (room: number) => `/api/manager/rooms/${room}/preview`;

describe('the preview', () => {
  let harness: RouterTestingHarness;
  let box: Box;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideApp() });
    TestBed.inject(TextService).choose('de');
    box = new Box();
    await box.loginAs('lisa');
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => vi.restoreAllMocks());

  const settled = () => box.settled(harness.fixture);
  const frame = () => document.querySelector<HTMLIFrameElement>('app-preview iframe');
  const select = (name: string) =>
    document.querySelector<HTMLSelectElement>(`app-preview select[name=${name}]`)!;
  const alert = () => textsOf('app-preview [role=alert]')[0];
  const pressed = () => textsOf('app-preview [aria-pressed=true]');

  async function press(text: string, within = 'app-preview'): Promise<void> {
    [...document.querySelectorAll<HTMLButtonElement>(`${within} button`)]
      .find((button) => button.textContent!.trim() === text)!
      .click();
    await settled();
  }

  async function choose(name: string, option: string): Promise<void> {
    const field = select(name);
    field.selectedIndex = [...field.options].findIndex(({ text }) => text.trim() === option);
    field.dispatchEvent(new Event('change'));
    await settled();
  }

  /** The box answers the request that is under way. */
  async function accept(room: number, token: string, currentGuest?: string): Promise<unknown> {
    const request = await box.request('POST', START(room));
    box.answer(request, { token, currentGuest });
    await settled();
    return request.request.body;
  }

  async function open(property: object = PROPERTY): Promise<void> {
    await harness.navigateByUrl('/rooms');
    box.answer(await box.request('GET', '/api/manager/devices'), []);
    await answerRooms(box, ROOMS, { property });
    await settled();
    document.querySelector<HTMLElement>('[aria-label="Vorschau von Scheune"]')!.click();
    await settled();
  }

  /** What is said to the guest app, which in the specs is an empty page. */
  function toGuestApp() {
    return vi.spyOn(frame()!.contentWindow!, 'postMessage').mockImplementation(() => undefined);
  }

  async function fromGuestApp(
    data: object,
    source: Window = frame()!.contentWindow!,
    origin = location.origin,
  ): Promise<void> {
    window.dispatchEvent(new MessageEvent('message', { data, source, origin }));
    await settled();
  }

  it('hands the token over by message, and only to the guest app that asks for it', async () => {
    await open();
    expect(await accept(2, 'preview-1', 'Familie Berger')).toEqual({ exampleGuest: false });
    const said = toGuestApp();

    await fromGuestApp({ gxpPreview: 'ready' }, window);
    await fromGuestApp(
      { gxpPreview: 'ready' },
      frame()!.contentWindow!,
      'https://elsewhere.example',
    );
    expect(said).not.toHaveBeenCalled();

    await fromGuestApp({ gxpPreview: 'ready' });
    expect(said).toHaveBeenCalledExactlyOnceWith(
      { gxpPreview: 'start', token: 'preview-1' },
      location.origin,
    );
    expect(document.body.innerHTML + location.href).not.toContain('preview-1');
    expect(frame()!.getAttribute('src')).toBe('/');
  });

  it('shows the room it was opened for with whoever is there, and any other', async () => {
    await open();
    await accept(2, 'preview-1', 'Familie Berger');
    expect(select('room').selectedOptions[0]!.text.trim()).toBe('Scheune');
    expect(select('guest').selectedOptions[0]!.text.trim()).toBe('Familie Berger (jetzt da)');
    expect(select('guest').disabled).toBe(true);
    // Material's own binding for the name wins over an attribute
    expect(document.querySelector('.close')!.getAttribute('aria-label')).toBe('Schließen');
    const first = frame();

    await choose('room', 'Dachstudio');
    expect(frame()).toBeNull();
    await accept(1, 'preview-2');
    expect(frame()).not.toBe(first);
    expect([...select('guest').options].map(({ text }) => text.trim())).toEqual([
      'Niemand (Standby)',
      'Beispielgast',
    ]);

    await choose('guest', 'Beispielgast');
    expect(await accept(1, 'preview-3')).toEqual({ exampleGuest: true });
    expect(select('guest').selectedOptions[0]!.text.trim()).toBe('Beispielgast');
  });

  it('changes language and appearance, and follows what is tapped in it', async () => {
    await open();
    await accept(2, 'preview-1');
    const said = toGuestApp();
    await fromGuestApp({ gxpPreview: 'shown', language: 'de', theme: 'light' });
    expect(pressed()).toEqual(['Deutsch', 'Hell']);

    await press('Englisch');
    expect(said).toHaveBeenLastCalledWith({ gxpPreview: 'show', language: 'en' }, location.origin);
    await fromGuestApp({ gxpPreview: 'shown', language: 'en', theme: 'dark' });
    expect(pressed()).toEqual(['Englisch', 'Dunkel']);
    await fromGuestApp({ gxpPreview: 'shown', language: 'de', theme: 'dark' });

    await choose('guest', 'Beispielgast');
    await accept(2, 'preview-2');
    const next = toGuestApp();
    await fromGuestApp({ gxpPreview: 'ready' });
    expect(next).toHaveBeenCalledExactlyOnceWith(
      { gxpPreview: 'start', token: 'preview-2', language: 'de' },
      location.origin,
    );
  });

  it('offers what guests may see, also where the tablet itself decides', async () => {
    const group = '[aria-label="Darstellung des Bildschirms"]';
    await open({ ...PROPERTY, languages: [{ code: 'de' }], appearances: [{ mode: 'system' }] });

    expect(textsOf(`${group} button`)).toEqual(['Hell', 'Dunkel']);
    expect(document.querySelector('[aria-label="Sprache des Bildschirms"]')).toBeNull();
  });

  it('says so when the token has ended, and goes on with a new one', async () => {
    await open();
    await accept(2, 'preview-1');
    await fromGuestApp({ gxpPreview: 'ended' });
    expect(frame()).toBeNull();
    expect(alert()).toContain('Die Vorschau ist beendet.');

    await press('Vorschau fortsetzen');
    await accept(2, 'preview-2');
    expect(alert()).toBe('');
    expect(frame()).not.toBeNull();
  });

  it('ends with the session and starts again by itself after the login', async () => {
    await open();
    await accept(2, 'preview-1');
    TestBed.inject(SessionService).refused('token-1');
    await settled();
    expect(frame()).toBeNull();
    expect(alert()).toContain('Die Vorschau ist beendet.');

    await box.loginAs('lisa');
    await settled();
    const request = await box.request('POST', START(2));
    expect(tokenOf(request)).toBe('Bearer token-2');
    box.answer(request, { token: 'preview-2' });
    await settled();
    expect(frame()).not.toBeNull();
  });

  it('asks only once more when the box had already ended the session', async () => {
    await open();
    await accept(2, 'preview-1');
    await fromGuestApp({ gxpPreview: 'ended' });
    await press('Vorschau fortsetzen');
    box.refuse(await box.request('POST', START(2)), 401);
    await settled();
    expect(TestBed.inject(SessionService).changeWaiting()).toBe(false);

    await box.loginAs('lisa');
    await settled();

    expect(box.open(START(2))).toBe(1);
  });

  it('names a room that is gone and a box that does not answer', async () => {
    await open();
    box.refuse(await box.request('POST', START(2)), 404, 'unknown-room');
    await settled();
    expect(alert()).toContain('Dieses Zimmer gibt es nicht mehr.');

    await press('Noch einmal versuchen');
    (await box.request('POST', START(2))).error(new ProgressEvent('error'));
    await settled();
    expect(alert()).toContain('Die Box ist nicht erreichbar.');
  });

  it('says that it does not show what is not saved', async () => {
    await harness.navigateByUrl('/property');
    box.answer(await box.request('GET', '/api/manager/property'), PROPERTY);
    // the shell, which reads the house, is not part of this spec
    await box.settled(harness.fixture);
    const { HouseStore } = await import('../core/house/house.store');
    const loaded = TestBed.inject(HouseStore).load();
    await box.answerHouse(ROOMS);
    await loaded;
    await settled();

    await press('Vorschau', 'app-property');
    await accept(1, 'preview-1');
    expect(document.querySelector('app-preview .notice--info')).toBeNull();
    await press('Schließen');

    const arrival = document.querySelector<HTMLInputElement>('#property-arrival')!;
    arrival.value = '16:00';
    arrival.dispatchEvent(new Event('input', { bubbles: true }));
    await settled();
    await press('Vorschau', 'app-property');
    expect(textsOf('app-preview .notice--info')[0]).toContain(
      'Die Vorschau zeigt, was gespeichert',
    );
    expect(arrival.value).toBe('16:00');
  });
});
