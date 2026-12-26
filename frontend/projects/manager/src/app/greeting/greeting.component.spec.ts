import { TestBed } from '@angular/core/testing';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HouseStore } from '../core/house/house.store';
import { TextService } from '../core/i18n/text.service';
import { SessionService } from '../core/session/session.service';
import { Box, PROPERTY, provideApp } from '../testing/box';
import { Panel, textsOf } from '../testing/panel';

const URL = '/api/manager/property';
const PREVIEW = '/api/manager/rooms/2/preview';

describe('GreetingComponent', () => {
  let harness: RouterTestingHarness;
  let box: Box;
  let panel: Panel;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-25T10:30:00Z') });
    TestBed.configureTestingModule({ providers: provideApp() });
    TestBed.inject(TextService).choose('de');
    box = new Box();
    await box.loginAs('lisa');
    const house = TestBed.inject(HouseStore).load();
    await box.answerHouse([{ id: 2, code: '2', displayName: 'Scheune' }]);
    await house;
    harness = await RouterTestingHarness.create();
    panel = new Panel(harness, box, 'greeting');
  });

  afterEach(() => vi.useRealTimers());

  async function open(property: object = PROPERTY, address = '/greeting'): Promise<void> {
    await harness.navigateByUrl(address);
    box.answer(await box.request('GET', URL), property, { ETag: '"v1"' });
    await panel.settled();
  }

  const note = (field: string) =>
    document.getElementById(`greeting-${field}-note`)!.textContent!.replace(/\s+/g, ' ').trim();
  const languages = () => textsOf('app-language-switch button');
  const chosen = () => textsOf('app-language-switch [aria-pressed=true]')[0];

  async function type(field: string, text: string): Promise<void> {
    panel.type(field, text);
    await panel.settled();
  }

  it('saves texts of both languages and sends what it does not show unchanged', async () => {
    await open();
    await type('headline.de', 'Willkommen im {property.name}! ');
    expect(note('headline.de')).toBe('Auf dem Bildschirm: Willkommen im Haus am See!');
    await panel.press('Englisch');
    await type('paragraph.en', 'Relax,\nenjoy.');
    await panel.press('Speichern');

    const request = await box.request('PUT', URL);
    expect(request.request.headers.get('If-Match')).toBe('"v1"');
    expect(request.request.body).toEqual({
      ...PROPERTY,
      headline: { ...PROPERTY.headline, de: 'Willkommen im {property.name}!' },
      paragraph: { ...PROPERTY.paragraph, en: 'Relax, enjoy.' },
    });
    box.answer(request, request.request.body, { ETag: '"v2"' });
    await panel.settled();
    expect(textsOf('app-save-bar [role=status]')).toEqual(['Gespeichert.']);
  });

  it('puts a placeholder where the cursor is, but never into another one', async () => {
    await open();
    const headline = panel.field('headline.de');
    headline.setSelectionRange(10, 10);
    await panel.press('Unterkunft');
    expect(headline.value).toBe('Willkommen{property.name}, {stay.displayName}!');
    expect(headline.selectionStart).toBe(25);
    expect(document.activeElement).toBe(headline);

    headline.setSelectionRange(30, 30); // inside of {stay.displayName}
    await panel.press('Abreisetag');
    expect(headline.value).toBe(
      'Willkommen{property.name}, {stay.displayName}{stay.checkOut|date}!',
    );
    expect(note('headline.de')).toBe(
      'Auf dem Bildschirm: WillkommenHaus am See, Familie Beispiel27.12.2026!',
    );
  });

  it('offers while nobody is there only what the box knows then', async () => {
    await open();
    panel.field('standbyMessage.de').dispatchEvent(new Event('focus'));
    await panel.settled();
    expect(textsOf('.insert button')).toEqual(['Unterkunft']);
  });

  it('shows which language lacks texts, and what guests read instead', async () => {
    await open({
      ...PROPERTY,
      headline: { de: 'Hallo, {stay.displayName}!' },
    });
    expect(languages()).toEqual(['Deutsch', 'Englisch unvollständig']);
    await panel.press('Englisch unvollständig');
    expect(note('headline.en')).toBe('Fehlt. Gäste lesen hier: Hallo, Familie Beispiel!');

    await type('headline.en', 'Hello!');
    expect(languages()).toEqual(['Deutsch', 'Englisch']);
  });

  it('does not count a language as incomplete that guests cannot choose', async () => {
    await open({
      ...PROPERTY,
      languages: [PROPERTY.languages[0]],
      headline: { de: 'Hallo!' },
    });
    expect(languages()).toEqual(['Deutsch', 'Englisch']);
    await panel.press('Englisch');
    expect(textsOf('.texts > .field__note')[0]).toContain('Gäste können Englisch zurzeit nicht');
  });

  it('opens with the language somebody comes for', async () => {
    await open(PROPERTY, '/greeting?language=en');
    expect(chosen()).toBe('Englisch');
  });

  it('leads to a problem in the language that does not show', async () => {
    await open();
    await type('standbyHeadline.de', '');
    await panel.press('Englisch');
    await panel.press('Speichern');

    expect(chosen()).toBe('Deutsch unvollständig');
    expect(document.activeElement?.id).toBe('greeting-standbyHeadline.de');
    expect(note('standbyHeadline.de')).toBe(
      'Hier darf nichts fehlen: Deutsch ist die Hauptsprache.',
    );

    await type('standbyHeadline.de', 'Bis bald, {stay.displayName}');
    await panel.press('Speichern');
    expect(note('standbyHeadline.de')).toContain('{stay.displayName} kennt die Box hier nicht.');
    expect(box.open(URL)).toBe(0);
  });

  it('warns of a colour on which the symbols of the guest app cannot be seen', async () => {
    await open();
    expect(note('colours')).toContain('Für Symbole');
    await type('brandPrimary', '#ffe066');
    expect(note('colours')).toContain('Zu hell: Hauptfarbe.');
    await panel.press('Speichern');
    expect((await box.request('PUT', URL)).request.body.brandPrimary).toBe('#ffe066');
  });

  it('takes the logo away, and names an image that is gone by now', async () => {
    await open();
    await panel.press('Entfernen'); // that of the picture of the house, the last one
    await panel.press('Speichern');
    const request = await box.request('PUT', URL);
    expect(request.request.body.artworkAssetId).toBeUndefined();
    expect(request.request.body.logoAssetId).toBe(11);
    box.refuse(request, 400, 'unknown-asset', {}, [{ field: 'logoAssetId' }]);
    await panel.settled();

    expect(note('logoAssetId')).toBe('Dieses Bild gibt es nicht mehr. Wähle ein anderes.');
    expect(document.activeElement?.id).toBe('greeting-logoAssetId');
  });

  it('overwrites nothing that was saved on the page of the property meanwhile', async () => {
    await open();
    await type('headline.de', 'Hallo!');
    await panel.press('Speichern');
    box.refuse(await box.request('PUT', URL), 412, 'changed-meanwhile');
    await panel.settled();
    expect(textsOf('app-form-alerts')[0]).toContain('Jemand anderes');

    await panel.press('Neuen Stand laden');
    box.answer(await box.request('GET', URL), { ...PROPERTY, name: 'Neu' }, { ETag: '"v2"' });
    await panel.settled();
    await type('headline.de', 'Hallo!');
    await panel.press('Speichern');
    const { headers, body } = (await box.request('PUT', URL)).request;
    expect(headers.get('If-Match')).toBe('"v2"');
    expect(body.name).toBe('Neu');
  });

  it('keeps what is entered while it is saving, as not saved yet', async () => {
    await open();
    await type('headline.de', 'Hallo');
    await panel.press('Speichern');
    const saving = await box.request('PUT', URL);
    await type('headline.de', 'Hallo zusammen');
    box.answer(saving, saving.request.body, { ETag: '"v2"' });
    await panel.settled();
    expect(panel.field('headline.de').value).toBe('Hallo zusammen');
    expect(textsOf('app-save-bar [role=status]')).toEqual(['Ungespeicherte Änderungen']);

    await panel.press('Speichern');
    const { headers, body } = (await box.request('PUT', URL)).request;
    expect(headers.get('If-Match')).toBe('"v2"');
    expect(body.headline.de).toBe('Hallo zusammen');
  });

  it('shows the saved screen beside it, and rests while the whole preview is open', async () => {
    await open();
    const answer = async (token: string) => {
      const request = await box.request('POST', PREVIEW);
      box.answer(request, { token });
      await panel.settled();
      return request.request.body;
    };
    expect(await answer('preview-1')).toEqual({ exampleGuest: true });
    const pane = () => document.querySelector('app-preview-pane iframe');
    const first = pane();
    expect(first).not.toBeNull();

    await type('headline.de', 'Hallo!');
    expect(pane()).toBe(first);
    await panel.press('Speichern');
    const saved = await box.request('PUT', URL);
    box.answer(saved, saved.request.body, { ETag: '"v2"' });
    await panel.settled();
    await answer('preview-2');
    expect(pane()).not.toBe(first);

    await panel.press('Vorschau');
    expect(pane()).toBeNull();
    await answer('preview-3');
    await panel.press('Schließen');
    await answer('preview-4');
    expect(pane()).not.toBeNull();
  });

  describe('while the whole preview is open', () => {
    const wholePreview = () => document.querySelector('app-preview iframe');
    const pane = () => document.querySelector('app-preview-pane iframe');

    /** The only one that asks for a token. */
    async function answerPreview(token: string): Promise<void> {
      const request = await box.request('POST', PREVIEW);
      expect(request.request.body).toEqual({ exampleGuest: false });
      expect(box.open(PREVIEW)).toBe(0);
      box.answer(request, { token });
      await panel.settled();
      expect(wholePreview()).not.toBeNull();
      expect(pane()).toBeNull();
    }

    it('leaves the token of a new login to it', async () => {
      await open();
      box.answer(await box.request('POST', PREVIEW), { token: 'preview-1' });
      await panel.settled();
      await panel.press('Vorschau');
      await answerPreview('preview-2');

      TestBed.inject(SessionService).refused('token-1');
      await panel.settled();
      expect(wholePreview()).toBeNull();
      await box.loginAs('lisa');
      await panel.settled();
      await answerPreview('preview-3');
    });

    it('asks for no token when something was saved meanwhile', async () => {
      await open();
      box.answer(await box.request('POST', PREVIEW), { token: 'preview-1' });
      await type('headline.de', 'Hallo!');
      await panel.press('Speichern');
      const saving = await box.request('PUT', URL);
      await panel.press('Vorschau');
      await answerPreview('preview-2');

      box.answer(saving, saving.request.body, { ETag: '"v2"' });
      await panel.settled();
      expect(box.open(PREVIEW)).toBe(0);
      expect(wholePreview()).not.toBeNull();
    });

    it('waits also when the form comes later', async () => {
      await harness.navigateByUrl('/greeting');
      await panel.press('Vorschau');
      await answerPreview('preview-1');

      box.answer(await box.request('GET', URL), PROPERTY, { ETag: '"v1"' });
      await panel.settled();
      expect(box.open(PREVIEW)).toBe(0);
      expect(wholePreview()).not.toBeNull();

      await panel.press('Schließen');
      box.answer(await box.request('POST', PREVIEW), { token: 'preview-2' });
      await panel.settled();
      expect(pane()).not.toBeNull();
    });
  });
});
