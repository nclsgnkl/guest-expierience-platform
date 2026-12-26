import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ModulePage } from '../../testing/module-page';
import { textsOf } from '../../testing/panel';

const REGENSBURG = { id: '10776', name: 'REGENSBURG', lat: 49.03, lon: 12.1, elevation: 365 };
const ARBER = { id: '10791', name: 'GROSSER ARBER', lat: 49.11, lon: 13.13, elevation: 1436 };
const STORED = { station: REGENSBURG, place: 'Regensburg' };
const FORECAST = '/api/manager/modules/weather/forecast';
const STATIONS = '/api/manager/modules/weather/stations';

describe('WeatherComponent', () => {
  let page: ModulePage;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-25T10:30:00Z') });
    page = await ModulePage.create('weather');
  });

  afterEach(() => vi.useRealTimers());

  async function answerForecast(state: object): Promise<void> {
    page.box.answer(await page.box.request('GET', FORECAST), state);
    await page.settled();
  }

  async function search(text: string) {
    page.type('station', text);
    await page.press('Suchen');
    return page.box.request('GET', STATIONS);
  }

  it('finds a station by name, suggests the place and saves both', async () => {
    await page.show({ station: null, place: null });
    expect(page.box.open(FORECAST)).toBe(0);
    const request = await search(' arber ');
    expect(request.request.params.toString()).toBe('query=arber');
    page.box.answer(request, [{ station: ARBER, distance: null }]);
    await page.settled();
    await page.press('Wählen');
    expect(page.field('place').value).toBe('Grosser Arber');
    expect(page.text('app-module-page')).toContain('Nach dem Speichern lädt die Box');

    expect((await page.save()).body).toEqual({ station: ARBER, place: 'Grosser Arber' });
    await answerForecast({ loading: false, issuedAt: '2026-12-25T09:00:00Z' });
    expect(page.text('app-load-state')).toContain('Vorhersage vom Fr, 25.12., 10:00');
  });

  it('asks for the nearest with coordinates, and keeps a place somebody wrote', async () => {
    await page.show({ ...STORED, place: 'Pentling' });
    await answerForecast({ loading: false });
    const request = await search('49,0134 12,1016');
    expect(request.request.params.toString()).toBe('lat=49.0134&lon=12.1016');
    page.box.answer(request, [
      { station: REGENSBURG, distance: 2 },
      { station: ARBER, distance: 75 },
    ]);
    await page.settled();
    expect(textsOf('.hit')[0]).toContain('365 m über dem Meer · 2 km entfernt');
    expect(textsOf('.hit')[0]).toContain('Gewählt');

    await page.press('Wählen');
    expect(page.field('place').value).toBe('Pentling');
  });

  it('says without internet why it finds nothing, and still saves the place', async () => {
    await page.show(STORED);
    await answerForecast({
      loading: false,
      issuedAt: '2026-12-20T09:00:00Z',
      error: 'download-failed',
    });
    expect(page.text('app-load-state')).toContain('Prüfe, ob die Box Internet hat');
    expect(page.text('app-load-state')).toContain('ist zu alt');

    page.box.refuse(await search('Regensburg'), 503, 'weather-stations-unavailable');
    await page.settled();
    expect(page.text('app-module-search [role=status]')).toContain('kommt aus dem Internet');

    page.type('place', 'Bei uns');
    expect((await page.save()).body).toEqual({ ...STORED, place: 'Bei uns' });
  });

  it('wants both or neither', async () => {
    await page.show(STORED);
    await answerForecast({ loading: false });
    page.type('place', ' ');
    await page.press('Speichern');
    expect(page.note('place')).toContain('Gib den Ort ein');

    await page.press('Entfernen');
    page.type('place', 'Pentling');
    await page.press('Speichern');
    expect(page.text('.problem')).toBe('Suche eine Station und wähle sie.');
    page.type('place', '');
    expect((await page.save()).body).toEqual({});
  });
});
