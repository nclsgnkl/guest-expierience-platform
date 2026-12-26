import { beforeEach, describe, expect, it } from 'vitest';

import { ModulePage } from '../../testing/module-page';

const STORED = {
  ssid: ' Lisa Gäste ',
  security: 'WPA',
  password: ' Käse & "Brot" ',
  hidden: false,
  note: { de: 'Im Garten schwächer.' },
};

describe('WlanComponent', () => {
  let page: ModulePage;

  beforeEach(async () => (page = await ModulePage.create('wlan')));

  it('begins empty while nothing is stored, and saves name and password exactly as typed', async () => {
    await page.open();
    page.box.refuse(await page.box.request('GET', page.url), 404, 'module-content-missing');
    await page.settled();
    expect(page.field('ssid').value).toBe('');

    page.type('ssid', STORED.ssid);
    page.type('password', STORED.password);
    await page.settled();
    expect(page.note('ssid')).toContain('Beginnt oder endet mit einem Leerzeichen');
    await page.press('Speichern');
    // nobody else has begun meanwhile
    page.box.refuse(await page.box.request('GET', page.url), 404, 'module-content-missing');
    const request = await page.box.request('PUT', page.url);

    expect(request.request.headers.has('If-Match')).toBe(false);
    expect(request.request.body).toEqual({ ...STORED, note: {} });
    page.box.answer(request, request.request.body, { ETag: '"v1"' });
    await page.settled();
    expect(page.state()).toBe('Gespeichert.');
    expect(page.field('ssid').value).toBe(STORED.ssid);
  });

  it('hides the password until somebody wants to see it, and again after saving', async () => {
    await page.show(STORED);
    // jsdom cannot mask a text, like an old browser
    expect(page.field('password').type).toBe('password');
    expect(document.body.textContent).not.toContain('Käse');

    await page.press('Zeigen');
    expect(page.field('password').type).toBe('text');
    page.type('ssid', 'Gast');
    await page.save();
    expect(page.field('password').type).toBe('password');
  });

  it('says in plain words what no Wi-Fi can have, and sends nothing', async () => {
    await page.show(STORED);
    page.type('ssid', 'ü'.repeat(17));
    page.type('password', 'Käse 12');
    await page.press('Speichern');
    expect(page.note('ssid')).toContain('Umlaute zählen dabei doppelt');
    expect(page.note('password')).toContain('mindestens 8 Zeichen');
    expect(document.activeElement).toBe(page.field('ssid'));

    page.type('ssid', 'ü'.repeat(16));
    page.type('password', 'ü'.repeat(32));
    await page.press('Speichern');
    expect(page.note('password')).toContain('63 Zeichen passen');
    page.type('password', '');
    await page.press('Speichern');
    expect(page.note('password')).toContain('Gib das Passwort ein');
    expect(page.box.open(page.url)).toBe(0);

    page.type('password', 'ü'.repeat(31));
    expect((await page.save()).body.password).toBe('ü'.repeat(31));
  });

  it('sends no password for an open network', async () => {
    await page.show(STORED);
    await page.choose('security', 'Offen (ohne Passwort)');
    expect(page.field('password')).toBeNull();
    page.field('hidden').click();
    await page.settled();

    expect((await page.save()).body).toEqual({
      ssid: STORED.ssid,
      security: 'OPEN',
      hidden: true,
      note: STORED.note,
    });
  });

  it('wants a note in the main language, if there is one at all', async () => {
    await page.show({ ...STORED, note: {} });
    await page.press('Englisch');
    page.type('note.en', 'Weaker in the garden.');
    await page.press('Speichern');

    expect(page.note('note.de')).toContain('Deutsch ist die Hauptsprache');
    page.type('note.de', 'x'.repeat(241));
    await page.press('Speichern');
    expect(page.note('note.de')).toContain('höchstens 240 Zeichen');
    expect(page.note('note.de')).toContain('241 von 240 Zeichen');
  });
});
