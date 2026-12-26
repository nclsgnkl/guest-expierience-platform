import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SessionService } from '../../core/session/session.service';
import { tokenOf } from '../../testing/box';
import { ModulePage } from '../../testing/module-page';
import { textsOf } from '../../testing/panel';

const URL = '/api/manager/modules/surroundings';
const STATE = `${URL}/state`;
const PLACES = `${URL}/places`;
const ADOPTED = `${URL}/places/adopted`;
const POSITION = { lat: 49.0134, lon: 12.1016 };

const part = (more: object = {}) => ({
  state: 'finished',
  loadedAt: '2026-12-24T02:00:00Z',
  checkedAt: '2026-12-24T02:00:00Z',
  matchesPosition: true,
  ...more,
});
const LOADED = { loading: false, map: part(), places: part() };
const NEVER = part({
  state: 'never-loaded',
  loadedAt: null,
  checkedAt: null,
  matchesPosition: false,
});

const found = (id: number, name: string, more: object = {}) => ({
  place: `node/${id}`,
  name,
  category: 'cafes',
  lat: 49.0144,
  lon: 12.1016,
  adopted: false,
  gone: false,
  ...more,
});
const EXTRAS = { note: {}, images: [], recommended: false, partner: false, link: null };
const adopted = (id: number, extras: object = {}) => ({
  place: `node/${id}`,
  extras: { ...EXTRAS, ...extras },
});
const OWN = {
  id: 'own/11111111-1111-1111-1111-111111111111',
  name: 'Hofladen',
  category: 'shopping',
  lat: 49.01,
  lon: 12.1,
  address: null,
  phone: null,
  extras: EXTRAS,
};
const content = (more: object = {}) => ({
  position: POSITION,
  signature: {},
  adoptedPlaces: [],
  ownPlaces: [],
  automaticUpdates: true,
  ...more,
});

describe('SurroundingsComponent', () => {
  let page: ModulePage;

  beforeEach(async () => {
    vi.useFakeTimers({
      toFake: ['Date', 'setInterval', 'clearInterval'],
      now: new Date('2026-12-25T10:30:00Z'),
    });
    page = await ModulePage.create('surroundings');
  });

  afterEach(() => vi.useRealTimers());

  async function answer(url: string, body: object): Promise<void> {
    page.box.answer(await page.box.request('GET', url), body);
    await page.settled();
  }

  /** Set up, with its map data. */
  async function show(stored: object, facts: object[] = [], state: object = LOADED): Promise<void> {
    await page.show(stored);
    if (facts.length > 0) {
      await answer(ADOPTED, facts);
    }
    await answer(STATE, state);
  }

  async function search(text: string, hits: object[]) {
    page.type('search', text);
    await page.press('Suchen');
    const request = await page.box.request('GET', PLACES);
    page.box.answer(request, hits);
    await page.settled();
    return request.request.params.toString();
  }

  const button = (text: string) =>
    [...document.querySelectorAll('button')].find(
      (candidate) => candidate.textContent!.trim() === text,
    );
  const row = (name: string) =>
    [...document.querySelectorAll('tbody tr')]
      .map((line) =>
        [...line.querySelectorAll('td, .badge')].map((cell) => cell.textContent!.trim()),
      )
      .map((cells) => cells.join(' | '))
      .find((text) => text.startsWith(name));
  const panel = () => document.querySelector('app-place-editor');

  async function edit(name: string): Promise<void> {
    document.querySelector<HTMLElement>(`[aria-label="${name} bearbeiten"]`)!.click();
    await page.settled();
  }

  /** In the open panel. */
  async function take(): Promise<void> {
    await page.settled();
    document.querySelector<HTMLFormElement>('app-place-editor form')!.requestSubmit();
    await page.settled();
  }

  async function note(name: string, text: string): Promise<void> {
    await edit(name);
    page.type('place-note.de', text);
    await take();
  }

  it('leads from a fresh box to the first place guests see', async () => {
    await page.show(content({ position: null }));
    expect(page.box.open(STATE)).toBe(0);
    expect(page.field('search')).toBeNull();
    expect(page.text('app-surroundings')).toContain('Trage oben die Lage der Unterkunft ein');

    page.type('position', 'https://www.google.com/maps/@49.0134,12.1016,17z');
    await page.settled();
    expect(page.note('position')).toContain('49,0134° Nord, 12,1016° Ost');
    expect(page.note('position')).toContain('von Regensburg');
    expect(page.note('position')).toContain('nur die Mitte der Karte');
    expect((await page.save()).body).toEqual(content());
    expect(page.field('position').value).toBe('49.0134, 12.1016');

    await answer(STATE, { loading: true, map: { ...NEVER, state: 'loading' }, places: NEVER });
    expect(textsOf('.part dt')).toEqual(['Karte', 'Orte']);
    expect(page.text('app-map-data')).toContain('Kommt nach der Karte');
    expect(page.field('search')).toBeNull();
    vi.advanceTimersByTime(5_000);
    await page.settled();
    await answer(STATE, LOADED);
    vi.advanceTimersByTime(60_000);
    await page.settled();
    expect(page.box.open(STATE)).toBe(0);

    expect(await search('café', [found(1, 'Café am Markt', { address: 'Markt 3' })])).toBe(
      'query=caf%C3%A9',
    );
    expect(textsOf('.hit')[0]).toContain('Café · 100 m · Markt 3');
    await page.press('Übernehmen');
    expect(textsOf('.hit')[0]).toContain('Dabei, noch nicht gespeichert');
    expect(row('Café am Markt')).toContain('Noch nicht gespeichert');
    expect(page.state()).toBe('Ungespeicherte Änderungen');

    const saved = await page.save('"v3"');
    expect(saved.headers.get('If-Match')).toBe('"v2"');
    expect(saved.body.adoptedPlaces).toEqual([adopted(1)]);
    await answer(ADOPTED, [found(1, 'Café am Markt', { adopted: true })]);
    expect(textsOf('.hit')[0]).toContain('Schon dabei');
    expect(row('Café am Markt')).not.toContain('gespeichert');
  });

  it('notices turned numbers and turns them back', async () => {
    await page.show(content({ position: null }));
    page.type('position', '12.1016, 49.0134');
    await page.settled();
    expect(page.note('position')).toContain('Vermutlich sind die beiden Zahlen vertauscht');

    await page.press('Vertauschen');
    expect(page.field('position').value).toBe('49.0134, 12.1016');
    expect(page.note('position')).not.toContain('vertauscht');
  });

  it('saves nothing as long as the position cannot be read, and says what to do', async () => {
    await page.show(content({ position: null }));
    page.type('position', 'https://maps.app.goo.gl/AbCdEf');
    await page.press('Speichern');

    expect(page.note('position')).toContain('Öffne ihn im Browser');
    expect(document.activeElement).toBe(page.field('position'));
    expect(page.box.open(URL)).toBe(0);
  });

  it('says what another position brings about before it is saved', async () => {
    await show(content());
    page.type('position', '49.02, 12.11');
    await page.settled();
    expect(page.text('.base')).toContain('Karte und Orte passen weiter');

    page.type('position', '48.0134, 12.1016');
    await page.settled();
    expect(page.text('.base')).toContain('111 km von der bisherigen Lage entfernt');
    expect(page.text('.base')).toContain('lädt die Box Karte und Orte neu');
    expect(button('Jetzt laden')!.disabled).toBe(true);

    page.field('automatic').click();
    await page.settled();
    expect(page.text('.base')).toContain('Drücke nach dem Speichern „Jetzt laden“');

    page.type('position', '');
    await page.settled();
    expect(page.text('.base')).toContain('Ohne Lage sehen Gäste eine Platzhalterseite');
  });

  it('tells the map from the places, with the error, the next attempt and loading now', async () => {
    const failed = { state: 'failed', checkedAt: '2026-12-25T08:00:00Z' };
    await show(content(), [], {
      loading: false,
      map: part(),
      places: part({ ...failed, error: 'insufficient-space', retryAt: '2026-12-25T12:00:00Z' }),
    });
    const [map, places] = textsOf('.parts .part');
    expect(map).toBe('KarteGeladen Do, 24.12., 03:00');
    expect(places).toContain('zu wenig Platz frei. Das Bisherige gilt weiter.');
    expect(places).toContain('Nächster Versuch Fr, 25.12., 13:00');

    await page.press('Jetzt laden');
    const refused = await page.box.request('POST', `${URL}/update`);
    page.box.refuse(refused, 429, 'surroundings-update-too-soon', { 'Retry-After': '1800' });
    await page.settled();
    expect(page.text('app-map-data')).toContain('wieder ab Fr, 25.12., 12:00');

    await page.press('Jetzt laden');
    const started = { loading: true, map: part({ state: 'loading' }), places: part() };
    page.box.answer(await page.box.request('POST', `${URL}/update`), started);
    await answer(STATE, started);
    expect(page.text('app-map-data')).toContain('Die Box lädt erst die Karte');
    expect(button('Jetzt laden')!.disabled).toBe(true);
  });

  it('gives up asking after a while instead of keeping the session alive', async () => {
    const loading = { loading: true, map: part({ state: 'loading' }), places: part() };
    await show(content(), [], loading);
    for (let minute = 0; minute < 11; minute++) {
      vi.advanceTimersByTime(60_000);
      await page.settled();
      if (!page.text('app-map-data').includes('Nachsehen')) {
        await answer(STATE, loading);
      }
    }
    expect(page.text('app-map-data')).toContain('Das dauert länger als üblich');
    vi.advanceTimersByTime(60_000);
    await page.settled();
    expect(page.box.open(STATE)).toBe(0);
  });

  it('works without internet: own places can be added, the search says why it cannot', async () => {
    const failed = { ...NEVER, state: 'failed', error: 'download-failed' };
    await show(content({ automaticUpdates: false }), [], {
      loading: false,
      map: failed,
      places: failed,
    });
    expect(page.text('app-map-data')).toContain('Prüfe, ob die Box Internet hat');
    expect(page.text('app-map-data')).toContain('Von selbst versucht es die Box nicht');
    expect(page.text('app-surroundings')).toContain('Die Suche braucht die Orte aus dem Internet');

    await page.press('Eigener Ort');
    await take();
    expect(page.note('place-name')).toContain('Gib dem Ort einen Namen');
    expect(document.activeElement).toBe(page.field('place-name'));
    page.type('place-name', ' Hofladen ');
    await page.choose('place-category', 'Einkaufen');
    page.type('place-position', '49.0224, 12.1016');
    page.type('place-phone', '0941 / 12-34');
    await page.settled();
    expect(page.note('place-position')).toContain('1 km von der Unterkunft');
    await take();
    expect(row('Hofladen')).toContain('Einkaufen | 1 km');

    const [own] = (await page.save()).body.ownPlaces;
    expect(own).toMatchObject({
      id: expect.stringMatching(/^own\/[0-9a-f-]{36}$/),
      name: 'Hofladen',
      category: 'shopping',
      lat: 49.0224,
      address: null,
      phone: '0941 / 12-34',
    });
  });

  it('searches by category alone and knows a place the map data hold twice', async () => {
    await show(content({ adoptedPlaces: [adopted(1)] }), [found(1, 'Café')]);
    await page.press('Suchen');
    expect(page.text('app-module-search [role=status]')).toBe('Gib mindestens 2 Zeichen ein.');
    await page.choose('search-category', 'Café');

    expect(await search('', [found(9, 'Café'), found(3, 'Kaffeehaus')])).toBe('category=cafes');
    expect(textsOf('.hit')[0]).toContain('Schon dabei');
    expect(textsOf('.hit')[1]).toContain('Übernehmen');
  });

  it('edits everything that only the host says about a place', async () => {
    await show(content({ adoptedPlaces: [adopted(1, { images: [7, 8], recommended: true })] }), [
      found(1, 'Café am Markt', { phone: '0941 1' }),
    ]);
    await edit('Café am Markt');
    expect(page.field('place-name')).toBeNull();
    expect(page.text('.facts')).toContain('0941 1');
    document
      .querySelector('#surroundings-images-7-handle')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    page.type('place-note.de', 'Der beste Kuchen');
    page.type('place-link', 'www.café-markt.de/karte?a=b c');
    page.type('place-offer.de', '10 % Rabatt');
    page.type('place-lastDay', '31.01.2027');
    await take();
    expect(page.note('place-redemption.de')).toContain('Hier darf nichts fehlen');
    page.type('place-redemption.de', 'Zimmerkarte zeigen');
    await take();
    expect(panel()).toBeNull();
    expect(row('Café am Markt')).toContain('Empfehlung');
    expect(row('Café am Markt')).toContain('10 % Rabatt bis So, 31.01.');
    expect(page.box.open(URL)).toBe(0);

    expect((await page.save()).body.adoptedPlaces).toEqual([
      {
        place: 'node/1',
        extras: {
          note: { de: 'Der beste Kuchen' },
          images: [8, 7],
          recommended: true,
          partner: false,
          link: 'https://www.café-markt.de/karte?a=b%20c',
          benefit: {
            offer: { de: '10 % Rabatt' },
            redemption: { de: 'Zimmerkarte zeigen' },
            lastDay: '2027-01-31',
          },
        },
      },
    ]);
  });

  it.each([
    ['http://cafe.example', 'nur Adressen mit https://'],
    ['javascript:alert(1)', 'keine Internetadresse'],
    ['https://lisa:geheim@cafe.example', 'keine Internetadresse'],
    ['Café am Markt', 'keine Internetadresse'],
  ])('takes no link like %s', async (link, problem) => {
    await show(content({ ownPlaces: [OWN] }));
    await edit('Hofladen');
    page.type('place-link', link);
    await take();
    expect(page.note('place-link')).toContain(problem);
    expect(panel()).not.toBeNull();
  });

  it('takes no last day that does not exist', async () => {
    await show(content({ ownPlaces: [OWN] }));
    await edit('Hofladen');
    page.type('place-lastDay', '31.02.2027');
    await take();
    expect(page.note('place-lastDay')).toContain('Dieses Datum gibt es nicht');
  });

  it('marks what is missing in new map data, with what guests see, and a benefit that is over', async () => {
    const benefit = { offer: { de: 'Kaffee' }, redemption: { de: 'Fragen' } };
    await show(
      content({
        adoptedPlaces: [
          adopted(1, { benefit: { ...benefit, lastDay: '2026-12-24' } }),
          adopted(2, { benefit: { ...benefit, lastDay: '2026-12-25' } }),
          adopted(3),
        ],
      }),
      [
        found(1, 'Alt'),
        found(2, 'Heute', { gone: true }),
        { place: 'node/3', adopted: true, gone: true },
      ],
    );

    expect(row('Alt')).toContain('Vorteil abgelaufen: Do, 24.12.');
    expect(row('Heute')).toContain('Kaffee bis Fr, 25.12.');
    expect(row('Heute')).toContain('Fehlt in neuen Kartendaten');
    expect(row('Heute')).toContain('Gäste sehen ihn weiter mit den letzten Angaben');
    expect(row('Unbekannter Ort (node/3)')).toContain('Gäste sehen ihn nicht');
  });

  it('shows a hundred places, takes no more and lets one go again', async () => {
    const ids = Array.from({ length: 100 }, (_, index) => index + 1);
    await show(
      content({ adoptedPlaces: ids.map((id) => adopted(id)) }),
      ids.map((id) => found(id, `Ort ${id}`)),
    );
    expect(textsOf('tbody tr')).toHaveLength(100);
    expect(page.text('.count')).toBe('100 von höchstens 100');
    await search('neu', [found(200, 'Neu')]);
    expect(button('Übernehmen')!.disabled).toBe(true);
    expect(button('Eigener Ort')!.disabled).toBe(true);

    await edit('Ort 17');
    await page.press('Aus deinen Orten entfernen');
    expect(page.question()).toBe('„Ort 17“ entfernen?');
    await page.press('Entfernen');
    expect(page.text('.removed')).toBe('Werden beim Speichern entfernt: Ort 17');
    await page.press('Übernehmen');
    const { adoptedPlaces } = (await page.save()).body;
    expect(adoptedPlaces).toHaveLength(100);
    expect(adoptedPlaces.at(-1)).toEqual(adopted(200));
  });

  it('asks before a panel is closed that holds something new', async () => {
    await show(content({ ownPlaces: [OWN] }));
    await edit('Hofladen');
    page.type('place-note.de', 'Gut');
    await page.settled();
    document.querySelector<HTMLElement>('app-panel .close')!.click();
    await page.settled();
    expect(page.question()).toBe('Änderungen verwerfen?');
    await page.press('Weiter bearbeiten');
    expect(page.field('place-note.de').value).toBe('Gut');
  });

  describe('with many changes that are not saved', () => {
    const before = [adopted(1), adopted(2), adopted(3)];
    const facts = [found(1, 'Bar'), found(2, 'Dom'), found(3, 'See')];

    beforeEach(async () => {
      await show(content({ adoptedPlaces: before, ownPlaces: [OWN] }), facts);
      await note('Bar', 'Meine Bar');
      await note('Hofladen', 'Mein Laden');
      await search('neu', [found(4, 'Neu')]);
      await page.press('Übernehmen');
      await edit('See');
      await page.press('Aus deinen Orten entfernen');
      await page.press('Entfernen');
    });

    const mine = [adopted(1, { note: { de: 'Meine Bar' } }), adopted(2), adopted(4)];
    const myOwn = [{ ...OWN, extras: { ...EXTRAS, note: { de: 'Mein Laden' } } }];

    it('keeps them over a login when the session has ended', async () => {
      await page.press('Speichern');
      page.box.refuse(await page.box.request('PUT', URL), 401);
      await page.settled();
      expect(row('Bar')).toContain('Noch nicht gespeichert');
      expect(page.state()).toBe('Ungespeicherte Änderungen');

      const login = TestBed.inject(SessionService).login('lisa', 'secret');
      await page.box.acceptLogin('lisa');
      await login;
      const again = await page.box.request('PUT', URL);
      expect(tokenOf(again)).toBe('Bearer token-2');
      expect(again.request.headers.get('If-Match')).toBe('"v1"');
      expect(again.request.body).toMatchObject({ adoptedPlaces: mine, ownPlaces: myOwn });
      page.box.answer(again, again.request.body, { ETag: '"v2"' });
      await page.settled();
      expect(page.state()).toBe('Gespeichert.');
    });

    it('puts them on top of what somebody else saved, and names what both changed', async () => {
      await page.press('Speichern');
      page.box.refuse(await page.box.request('PUT', URL), 412, 'changed-meanwhile');
      await page.settled();
      expect(page.text('app-form-alerts')).toContain('Deine Änderungen bleiben dabei');

      await page.press('Neuen Stand laden');
      const theirs = content({
        signature: { de: 'Tom' },
        adoptedPlaces: [
          adopted(1, { note: { de: 'Toms Bar' } }),
          adopted(2, { recommended: true }),
          adopted(3),
          adopted(5),
        ],
        ownPlaces: [OWN],
      });
      page.box.answer(await page.box.request('GET', URL), theirs, { ETag: '"v7"' });
      await answer(ADOPTED, [...facts, found(5, 'Turm')]);
      expect(page.text('app-surroundings')).toContain('auch jemand anderes geändert: Bar.');
      expect(page.state()).toBe('Ungespeicherte Änderungen');
      expect(page.field('signature.de').value).toBe('Tom');

      const { headers, body } = await page.save('"v8"');
      expect(headers.get('If-Match')).toBe('"v7"');
      expect(body.signature).toEqual({ de: 'Tom' });
      expect(body.adoptedPlaces).toEqual([
        mine[0],
        adopted(2, { recommended: true }),
        adopted(5),
        adopted(4),
      ]);
      expect(body.ownPlaces).toEqual(myOwn);
    });

    describe('of which somebody else deleted a place', () => {
      beforeEach(async () => {
        await page.press('Speichern');
        page.box.refuse(await page.box.request('PUT', URL), 412, 'changed-meanwhile');
        await page.settled();
        await page.press('Neuen Stand laden');
        page.box.answer(
          await page.box.request('GET', URL),
          content({ adoptedPlaces: [adopted(2)], ownPlaces: [OWN] }),
          { ETag: '"v7"' },
        );
        await answer(ADOPTED, facts);
        expect(page.text('app-surroundings')).toContain('auch jemand anderes geändert: Bar.');
      });

      it('goes back to what they saved, and says nothing of both any more', async () => {
        await page.press('Verwerfen');
        expect(page.text('app-surroundings')).not.toContain('auch jemand anderes geändert');
        expect(row('Bar')).toBeUndefined();
        expect(row('Dom')).toBeDefined();

        await note('Dom', 'Hoch');
        expect(row('Dom')).toContain('Noch nicht gespeichert');
        expect(page.text('app-surroundings')).not.toContain('auch jemand anderes geändert');
      });

      it('lets that place go here, too', async () => {
        await edit('Bar');
        await page.press('Aus deinen Orten entfernen');
        await page.press('Entfernen');
        expect(row('Bar')).toBeUndefined();
        expect(page.text('app-surroundings')).not.toContain('auch jemand anderes geändert');

        const { body } = await page.save('"v8"');
        expect(body.adoptedPlaces).toEqual([adopted(2), adopted(4)]);
      });
    });

    it('has nothing left to save when only the answer to saving was lost', async () => {
      await page.press('Speichern');
      const lost = await page.box.request('PUT', URL);
      const stored = lost.request.body;
      lost.error(new ProgressEvent('error'));
      await page.settled();
      expect(page.text('app-form-alerts')).toContain('Die Box ist nicht erreichbar');
      expect(page.state()).toBe('Ungespeicherte Änderungen');

      await page.press('Speichern');
      page.box.refuse(await page.box.request('PUT', URL), 412, 'changed-meanwhile');
      await page.settled();
      await page.press('Neuen Stand laden');
      page.box.answer(await page.box.request('GET', URL), stored, { ETag: '"v2"' });
      await page.settled();
      expect(page.state()).toBe('');
      expect(textsOf('tbody tr')).toHaveLength(4);
    });
  });

  it('names the place whose image was deleted meanwhile, and keeps everything', async () => {
    await show(content({ adoptedPlaces: [adopted(1, { images: [7] }), adopted(2)] }), [
      found(1, 'Bar'),
      found(2, 'Dom'),
    ]);
    await note('Dom', 'Hoch');
    await page.press('Speichern');
    page.box.refuse(await page.box.request('PUT', URL), 400, 'unknown-asset', {}, [
      { reference: '7' },
    ]);
    await page.settled();
    expect(page.text('app-surroundings')).toContain('Ein Bild gibt es nicht mehr, bei: Bar.');
    expect(row('Dom')).toContain('Noch nicht gespeichert');
  });
});
