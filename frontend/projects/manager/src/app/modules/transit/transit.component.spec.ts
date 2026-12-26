import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ModulePage } from '../../testing/module-page';
import { textsOf } from '../../testing/panel';

const MARKET = { name: 'Marktplatz', lat: 49.01, lon: 12.09 };
const STATION = { name: 'Hauptbahnhof', lat: 49.012, lon: 12.099 };
const TIMETABLE = '/api/manager/modules/transit/timetable';
const STOPS = '/api/manager/modules/transit/stops';
const LOADED = {
  loading: false,
  builtAt: '2026-12-24T02:00:00Z',
  validUntil: '2027-01-23T02:00:00Z',
  checkedAt: '2026-12-25T02:00:00Z',
  stopsWithoutData: [] as string[],
};
const NOTHING = { loading: false, stopsWithoutData: [] as string[] };

describe('TransitComponent', () => {
  let page: ModulePage;

  beforeEach(async () => {
    vi.useFakeTimers({
      toFake: ['Date', 'setInterval', 'clearInterval'],
      now: new Date('2026-12-25T10:30:00Z'),
    });
    page = await ModulePage.create('transit');
  });

  afterEach(() => vi.useRealTimers());

  async function answerTimetable(state: object): Promise<void> {
    page.box.answer(await page.box.request('GET', TIMETABLE), state);
    await page.settled();
  }

  /** The next look at the state, which comes after a pause. */
  async function later(ms = 5_000): Promise<void> {
    vi.advanceTimersByTime(ms);
    await page.settled();
  }

  async function search(text: string) {
    page.type('search', text);
    await page.press('Suchen');
    return page.box.request('GET', STOPS);
  }

  const names = () => textsOf('app-arrange-list .name');

  it('adds a stop near the town that is only typed so far, sorts and saves', async () => {
    await page.show({ region: null, stops: [MARKET] });
    await answerTimetable(LOADED);
    page.type('region', ' Regensburg ');
    const request = await search('bahnhof');
    expect(request.request.params.toString()).toBe('query=bahnhof&region=Regensburg');
    // a newer timetable has the first one a few metres further
    page.box.answer(request, [
      { ...MARKET, lat: 49.0101, area: '200 m' },
      { ...STATION, area: '1,2 km' },
    ]);
    await page.settled();
    expect(textsOf('.hit')[0]).toContain('Dabei');
    expect(textsOf('.hit')[1]).toContain('1,2 km von Regensburg');
    await page.press('Hinzufügen');
    document
      .querySelectorAll('.handle')[1]!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    await page.settled();
    expect(names()).toEqual(['Hauptbahnhof', 'Marktplatz']);

    expect((await page.save()).body).toEqual({
      region: 'Regensburg',
      stops: [{ ...STATION, area: '1,2 km' }, MARKET],
    });
  });

  it('waits for the first timetable, asks only while it loads and then searches by itself', async () => {
    await page.show({ region: null, stops: [] });
    expect(page.box.open(TIMETABLE)).toBe(0);
    page.box.refuse(await search('markt'), 503, 'transit-timetable-loading');
    await answerTimetable({ ...NOTHING, loading: true });
    expect(page.text('app-module-search [role=status]')).toContain('Danach geht die Suche');
    expect(page.box.open(TIMETABLE)).toBe(0);

    await later();
    await answerTimetable(NOTHING);
    page.box.answer(await page.box.request('GET', STOPS), [MARKET]);
    await page.settled();
    expect(textsOf('.hit')).toHaveLength(1);

    await later(60_000);
    expect(page.box.open(TIMETABLE)).toBe(0);
  });

  it('says without internet why it finds nothing, while what is stored can still be changed', async () => {
    await page.show({ region: null, stops: [MARKET, STATION] });
    await answerTimetable({
      ...NOTHING,
      error: 'download-failed',
      stopsWithoutData: ['Marktplatz', 'Hauptbahnhof'],
    });
    expect(page.text('app-load-state')).toContain('Prüfe, ob die Box Internet hat');

    page.box.refuse(await search('markt'), 503, 'transit-timetable-loading');
    await answerTimetable({ ...NOTHING, error: 'download-failed' });
    expect(page.text('app-module-search [role=status]')).toContain('Was gespeichert ist, bleibt');

    document.querySelector<HTMLButtonElement>('.remove')!.click();
    await page.settled();
    expect((await page.save()).body.stops).toEqual([STATION]);
  });

  it('gives up after a while instead of keeping the session alive', async () => {
    await page.show({ region: null, stops: [MARKET] });
    for (let minute = 0; minute <= 5; minute++) {
      await answerTimetable({ ...NOTHING, loading: true });
      await later(60_000);
    }
    expect(page.box.open(TIMETABLE)).toBe(0);
    expect(page.text('app-load-state')).toContain('Das dauert länger als üblich');

    await page.press('Nachsehen');
    await answerTimetable(LOADED);
    expect(page.text('app-load-state')).toContain('Fahrplan vom Do, 24.12., 03:00');
  });

  it('names stops without data, and loads again what has failed', async () => {
    await page.show({ region: null, stops: [MARKET, STATION] });
    await answerTimetable({
      ...LOADED,
      error: 'insufficient-space',
      stopsWithoutData: ['Hauptbahnhof'],
    });
    const notes = textsOf('app-arrange-list .texts');
    expect(notes[0]).not.toContain('keine Abfahrten');
    expect(notes[1]).toContain('keine Abfahrten für diese Haltestelle');
    expect(page.text('app-load-state')).toContain('zu wenig Platz');

    await page.press('Noch einmal laden');
    const request = await page.box.request('PUT', page.url);
    expect(request.request.headers.get('If-Match')).toBe('"v1"');
    expect(request.request.body.stops).toEqual([MARKET, STATION]);
  });

  it('takes no more than eight', async () => {
    const stops = Array.from({ length: 8 }, (_, index) => ({ ...MARKET, name: `Halt ${index}` }));
    await page.show({ region: null, stops });
    await answerTimetable(LOADED);
    page.box.answer(await search('bahnhof'), [STATION]);
    await page.settled();

    expect(document.querySelector<HTMLButtonElement>('.hit button')!.disabled).toBe(true);
    expect(page.text('app-module-page')).toContain('Mehr als 8 Haltestellen passen nicht');
  });
});
