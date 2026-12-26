import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { PROPERTY } from '../../testing/box';
import { ModulePage } from '../../testing/module-page';
import { textsOf } from '../../testing/panel';
import { UnsavedChanges } from '../page/unsaved-changes';

const STORED = {
  ssid: 'Gast',
  security: 'WPA',
  password: 'geheim 123',
  hidden: false,
  note: { de: 'Hallo' },
};

/** What every module's page does, seen at one of them. */
describe('the page of a module', () => {
  let page: ModulePage;

  beforeEach(async () => (page = await ModulePage.create('wlan')));

  const links = () =>
    [...document.querySelectorAll('app-module-page > [role=status] a')].map((link) =>
      link.getAttribute('href'),
    );

  it('says whether guests have the section in their menu, under which name, and leads there', async () => {
    await page.open([{ menuItemKey: 'wlan', label: { de: 'Internet' } }]);
    await page.settled();
    expect(textsOf('h1')).toEqual(['WLAN']);
    expect(page.text('app-module-page > [role=status]')).toContain('als „Internet“');
    expect(links()).toEqual(['/menu']);
  });

  it('says when the section is not in the menu', async () => {
    await page.open([{ menuItemKey: 'wlan', enabled: false }]);
    await page.settled();
    expect(page.text('app-module-page > [role=status]')).toContain('ist nicht im Menü');
    expect(links()).toEqual(['/menu']);
  });

  it('starts over with what cannot be read only after a question, and replaces it by saving', async () => {
    await page.open();
    page.box.refuse(await page.box.request('GET', page.url), 409, 'module-content-unreadable');
    await page.settled();
    expect(page.field('ssid')).toBeNull();

    await page.press('Neu beginnen');
    expect(page.question()).toBe('Diesen Bereich neu beginnen?');
    await page.press('Abbrechen');
    expect(page.field('ssid')).toBeNull();
    await page.press('Neu beginnen');
    await page.press('Neu beginnen');
    page.type('ssid', 'Gast');
    page.type('password', 'geheim 123');
    await page.press('Speichern');
    page.box.refuse(await page.box.request('GET', page.url), 409, 'module-content-unreadable');
    const request = await page.box.request('PUT', page.url);
    expect(request.request.headers.has('If-Match')).toBe(false);
  });

  it('keeps what is entered while it is saving, as not saved yet', async () => {
    await page.show(STORED);
    page.type('ssid', 'Neu');
    await page.press('Speichern');
    const saving = await page.box.request('PUT', page.url);
    page.type('ssid', 'Neuer');
    page.type('password', 'noch geheimer');
    await page.settled();
    page.box.answer(saving, saving.request.body, { ETag: '"v2"' });
    await page.settled();
    expect(saving.request.body).toMatchObject({ ssid: 'Neu', password: 'geheim 123' });
    expect(page.field('ssid').value).toBe('Neuer');
    expect(page.field('password').value).toBe('noch geheimer');
    expect(page.state()).toBe('Ungespeicherte Änderungen');

    const { headers, body } = await page.save('"v3"');
    expect(headers.get('If-Match')).toBe('"v2"');
    expect(body).toMatchObject({ ssid: 'Neuer', password: 'noch geheimer' });
    expect(page.state()).toBe('Gespeichert.');
  });

  it('goes back to what was saved, not to what was there before', async () => {
    await page.show(STORED);
    page.type('ssid', 'Neu');
    await page.press('Speichern');
    const saving = await page.box.request('PUT', page.url);
    page.type('ssid', 'Neuer');
    page.box.answer(saving, saving.request.body, { ETag: '"v2"' });
    await page.settled();

    await page.press('Verwerfen');
    expect(page.field('ssid').value).toBe('Neu');
    expect(page.state()).toBe('Gespeichert.');
  });

  it('overwrites nothing that somebody else saved', async () => {
    await page.show(STORED);
    page.type('ssid', 'Neu');
    expect(TestBed.inject(UnsavedChanges).any()).toBe(true);
    await page.press('Speichern');
    page.box.refuse(await page.box.request('PUT', page.url), 412, 'changed-meanwhile');
    await page.settled();
    expect(page.text('app-form-alerts')).toContain('Jemand anderes');
    expect(page.field('ssid').value).toBe('Neu');

    await page.press('Neuen Stand laden');
    page.box.answer(
      await page.box.request('GET', page.url),
      { ...STORED, ssid: 'Von Tom' },
      { ETag: '"v2"' },
    );
    await page.settled();
    expect(page.field('ssid').value).toBe('Von Tom');
    expect(page.text('app-form-alerts')).toBe('');
  });

  it('overwrites nothing either when somebody else was the first to set it up', async () => {
    await page.open();
    page.box.refuse(await page.box.request('GET', page.url), 404, 'module-content-missing');
    await page.settled();
    page.type('ssid', 'Neu');
    page.type('password', 'geheim 123');
    await page.press('Speichern');
    page.box.answer(await page.box.request('GET', page.url), STORED, { ETag: '"v1"' });
    await page.settled();

    expect(page.text('app-form-alerts')).toContain('Jemand anderes');
    expect(page.box.open(page.url)).toBe(0);
  });

  it('shows what is missing when the property has another main language by now', async () => {
    await page.show(STORED);
    page.type('ssid', 'Neu');
    await page.press('Speichern');
    page.box.refuse(await page.box.request('PUT', page.url), 400, 'missing-main-language');
    await page.box.answerHouse([], { ...PROPERTY, mainLanguage: 'en' });
    await page.settled();

    expect(page.note('note.en')).toContain('Englisch ist die Hauptsprache');
    expect(page.state()).toBe('Ungespeicherte Änderungen');
  });

  it('offers to try again when the box cannot be reached', async () => {
    await page.open();
    (await page.box.request('GET', page.url)).error(new ProgressEvent('error'));
    await page.settled();
    expect(page.text('app-form-alerts')).toContain('Die Box ist nicht erreichbar.');

    await page.press('Noch einmal versuchen');
    page.box.answer(await page.box.request('GET', page.url), STORED, { ETag: '"v1"' });
    await page.settled();
    expect(page.field('ssid').value).toBe('Gast');
  });
});
