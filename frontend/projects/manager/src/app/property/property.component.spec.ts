import { TestBed } from '@angular/core/testing';
import { RouterTestingHarness } from '@angular/router/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { HouseStore } from '../core/house/house.store';
import { TextService } from '../core/i18n/text.service';
import { Box, PROPERTY, provideApp } from '../testing/box';

const URL = '/api/manager/property';

describe('PropertyComponent', () => {
  let harness: RouterTestingHarness;
  let page: HTMLElement;
  let box: Box;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideApp() });
    TestBed.inject(TextService).choose('de');
    box = new Box();
    await box.loginAs('lisa');
    // the frame around the pages does that
    const house = TestBed.inject(HouseStore).load();
    await box.answerHouse([]);
    await house;
    harness = await RouterTestingHarness.create();
  });

  async function open(property: object = PROPERTY): Promise<void> {
    await harness.navigateByUrl('/property');
    page = harness.routeNativeElement!;
    box.answer(await box.request('GET', URL), property, { ETag: '"v1"' });
    await settled();
  }

  const settled = () => box.settled(harness.fixture);
  const field = (name: string) => page.querySelector<HTMLInputElement>(`#property-${name}`)!;
  const state = () => page.querySelector('app-save-bar [role=status]')!.textContent!.trim();

  async function type(name: string, text: string): Promise<void> {
    field(name).value = text;
    field(name).dispatchEvent(new Event('input', { bubbles: true }));
    await settled();
  }

  async function press(text: string): Promise<void> {
    [...document.querySelectorAll('button')]
      // the one in front, where a question has the same button as the page
      .filter((button) => button.textContent!.trim() === text)
      .at(-1)!
      .click();
    await settled();
  }

  it('saves the times together with everything else the property has', async () => {
    await open();
    expect([field('arrival').value, field('departure').value]).toEqual(['15:00', '11:00']);

    await type('arrival', '16');
    expect(state()).toBe('Ungespeicherte Änderungen');
    await press('Speichern');

    const request = await box.request('PUT', URL);
    expect(request.request.headers.get('If-Match')).toBe('"v1"');
    expect(request.request.body).toEqual({ ...PROPERTY, defaultCheckInTime: '16:00' });
    box.answer(request, request.request.body, { ETag: '"v2"' });
    await settled();
    expect(state()).toBe('Gespeichert.');

    await type('departure', '10:00');
    await press('Speichern');
    const next = await box.request('PUT', URL);
    expect(next.request.headers.get('If-Match')).toBe('"v2"');
    expect(next.request.body.defaultCheckInTime).toBe('16:00');
  });

  it('names a time that does not exist, and takes the old one back', async () => {
    await open();
    await type('departure', '25:00');
    await press('Speichern');

    expect(field('departure').getAttribute('aria-invalid')).toBe('true');
    expect(page.querySelector('#property-departure-note')?.textContent?.trim()).toBe(
      'Gib eine Uhrzeit ein, zum Beispiel 15:00.',
    );
    expect(document.activeElement).toBe(field('departure'));
    expect(box.open(URL)).toBe(0);

    await press('Verwerfen');
    expect(field('departure').value).toBe('11:00');
    expect(state()).toBe('');
  });

  it('overwrites nothing that somebody else saved, and loads that on request', async () => {
    await open();
    await type('arrival', '16:00');
    await press('Speichern');
    box.refuse(await box.request('PUT', URL), 412, 'changed-meanwhile');
    await settled();

    expect(page.querySelector('[role=alert]')?.textContent).toContain('Jemand anderes');
    // in sight from the lower edge, and "Neuen Stand laden" comes next
    expect(document.activeElement).toBe(page.querySelector('app-form-alerts'));
    expect(field('arrival').value).toBe('16:00');

    await press('Neuen Stand laden');
    box.answer(await box.request('GET', URL), { ...PROPERTY, defaultCheckInTime: '14:00' });
    await settled();
    expect(field('arrival').value).toBe('14:00');
    expect(page.querySelector('[role=alert]')?.textContent?.trim()).toBe('');
  });

  const note = (name: string) =>
    page.querySelector(`#property-${name}-note`)!.textContent!.replace(/\s+/g, ' ').trim();

  async function choose(name: string, value: string): Promise<void> {
    const select = page.querySelector<HTMLSelectElement>(`#property-${name}`)!;
    select.value = value;
    select.dispatchEvent(new Event('change'));
    await settled();
  }

  async function tick(text: string): Promise<void> {
    [...page.querySelectorAll('label')]
      .find((label) => label.textContent!.trim() === text)!
      .querySelector('input')!
      .click();
    await settled();
  }

  const checks = (group: string) =>
    Object.fromEntries(
      [...page.querySelectorAll(`#property-${group} label`)].map((label) => [
        label.textContent!.trim(),
        label.querySelector('input')!.checked,
      ]),
    );

  it('saves the name and the time zone, and says what that does to the stays', async () => {
    await open();
    expect(note('timezone')).toBe('');
    await type('name', ' Haus am Hang ');
    await choose('timezone', 'Atlantic/Canary');
    expect(note('timezone')).toContain('Vorhandene Aufenthalte');
    await press('Speichern');

    const { body } = (await box.request('PUT', URL)).request;
    expect(body).toEqual({ ...PROPERTY, name: 'Haus am Hang', timezone: 'Atlantic/Canary' });
  });

  it('keeps a time zone that the browser does not know', async () => {
    await open({ ...PROPERTY, timezone: 'Mars/Olympus_Mons' });
    expect(field('timezone').value).toBe('Mars/Olympus_Mons');
  });

  it('explains why a language without all texts cannot be the main one, and leads there', async () => {
    await open({
      ...PROPERTY,
      headline: { de: 'Willkommen!' },
      standbyMessage: { de: 'Bis bald', en: ' ' },
    });
    await choose('mainLanguage', 'en');

    expect(note('mainLanguage')).toContain('Es fehlen: Überschrift, Text (wenn niemand da ist).');
    expect(page.querySelector('#property-mainLanguage-note a')?.getAttribute('href')).toBe(
      '/greeting?language=en',
    );
    await press('Speichern');
    expect(document.activeElement?.id).toBe('property-mainLanguage');
    expect(box.open(URL)).toBe(0);
  });

  it('offers the new main language, too, and only the others can be taken away', async () => {
    const german = { ...PROPERTY, languages: [PROPERTY.languages[0]] };
    await open(german);
    expect(checks('languages')).toEqual({ Englisch: false });
    await choose('mainLanguage', 'en');
    expect(checks('languages')).toEqual({ Deutsch: true });
    await tick('Deutsch');
    await press('Speichern');

    const { body } = (await box.request('PUT', URL)).request;
    expect(body).toEqual({
      ...PROPERTY,
      mainLanguage: 'en',
      languages: [{ code: 'en', shortLabel: 'EN', label: 'English', locale: 'en-GB' }],
    });
  });

  it('starts with another appearance when the present one is not offered any more', async () => {
    await open();
    await tick('Wie das Tablet');
    await tick('Hell');
    expect(note('appearances')).toBe('Zu Beginn zeigt der Bildschirm dann „Dunkel“.');
    await press('Speichern');
    const { body } = (await box.request('PUT', URL)).request;
    expect(body.appearances).toEqual([
      { mode: 'dark', icon: 'phosphorMoon' },
      { mode: 'system', icon: 'phosphorCircleHalf' },
    ]);
    expect(body.defaultAppearance).toBe('dark');
  });

  it('needs at least one appearance', async () => {
    await open();
    await tick('Hell');
    await tick('Dunkel');
    await press('Speichern');
    expect(note('appearances')).toBe('Wähle mindestens eine Darstellung.');
    expect(document.activeElement?.id).toBe('property-appearances');
  });

  describe('the images', () => {
    const IMAGES = '/api/manager/assets';
    const image = (id: number, name: string, uses: object[] = []) => ({
      id,
      name,
      kind: 'ARTWORK',
      uploadedAt: '2026-12-24T10:00:00Z',
      uses,
    });
    const LIST = [
      image(5, 'Herbst.jpg'),
      image(4, 'Haus.jpg', [
        { place: 'PROPERTY_ARTWORK' },
        { place: 'ROOM_ARTWORK', roomId: 2, roomName: 'Scheune' },
      ]),
      image(3, '', [
        { place: 'MODULE', module: 'surroundings', moduleLabel: { de: 'Umgebung', en: 'Nearby' } },
      ]),
    ];
    const items = () =>
      [...page.querySelectorAll('app-image-list .image')].map((item) =>
        [...item.querySelectorAll('.image__name, .use')].map((part) =>
          part.textContent!.replace(/\s+/g, ' ').trim(),
        ),
      );

    it('say where each is used, and only one that is not can be deleted', async () => {
      await open();
      box.answer(await box.request('GET', IMAGES), LIST);
      await settled();

      expect(items()).toEqual([
        ['Herbst.jpg', 'Nicht verwendet Löschen'],
        ['Haus.jpg', 'Hausbild', 'Bild von Scheune'],
        ['Ohne Namen', 'Umgebung'],
      ]);
      const links = [...page.querySelectorAll('app-image-list a')];
      expect(links.map((link) => link.getAttribute('href'))).toEqual([
        '/greeting',
        '/rooms/2/look',
        '/sections/surroundings',
      ]);

      await press('Löschen');
      await press('Löschen');
      box.answer(await box.request('DELETE', `${IMAGES}/5`), null);
      await settled();
      box.answer(await box.request('GET', IMAGES), LIST.slice(1));
      await settled();
      expect(items().length).toBe(2);
    });

    it('stay when somebody has used one meanwhile, and say so', async () => {
      await open();
      box.answer(await box.request('GET', IMAGES), LIST);
      await settled();
      await press('Löschen');
      await press('Löschen');
      box.refuse(await box.request('DELETE', `${IMAGES}/5`), 409, 'asset-in-use');
      await settled();
      box.answer(await box.request('GET', IMAGES), [
        image(5, 'Herbst.jpg', [{ place: 'PROPERTY_LOGO' }]),
      ]);
      await settled();

      expect(items()).toEqual([['Herbst.jpg', 'Logo']]);
      expect(page.querySelector('app-image-list [role=alert]')?.textContent).toContain(
        'wird inzwischen verwendet',
      );
    });
  });
});
