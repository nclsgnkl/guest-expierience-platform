import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideIcons } from '@ng-icons/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PropertyContentService } from '../../core/content/property-content.service';
import { GuestAssetService } from '../../core/guest/guest-asset.service';
import { REGISTERED_ICONS } from '../../core/icons/registered-icons';
import { LIVE_WAITING, type LiveState } from '../../core/modules/module-api';
import { ROWS } from './umgebung-list.component';
import { UmgebungModuleComponent } from './umgebung-module.component';
import { UMGEBUNG_LIVE, UMGEBUNG_MODULE } from './umgebung.definition';

/** Friday, 14:20 at the property. */
const NOW = Date.parse('2026-12-25T13:20:00Z');
const DAY_MS = 86_400_000;

interface PlaceWire {
  id: string;
  name: string;
  category: string;
  distance: number;
  address?: string;
  phone?: string;
  hours?: string[][];
}
const place = (id: string, category: string, distance: number, rest: Partial<PlaceWire> = {}) => ({
  id,
  name: `Ort ${id}`,
  category,
  lat: 49,
  lon: 12,
  distance,
  ...rest,
});
const PLACES = [
  place('inn', 'restaurants', 450, {
    address: 'Dorfstr. 3, 12345 Talbrunn',
    phone: '+49 9999 12345',
    hours: [[], ...Array.from({ length: 6 }, () => ['11:30-22:00'])],
  }),
  place('market', 'shopping', 250),
  place('pizza', 'restaurants', 560),
  place('pharmacy', 'health', 700),
];
const stop = (id: string, distance: number, rest: object = {}) => ({
  id,
  name: `Halt ${id}`,
  lat: 49,
  lon: 12,
  distance,
  kind: null,
  lines: null,
  ...rest,
});
const EXTRAS: Record<string, object> = {
  inn: {
    recommended: true,
    partner: true,
    images: [5, 6],
    note: { de: 'Fragt nach $& am Kamin.', en: 'Ask for the fireplace.' },
    benefit: {
      offer: { de: '10 % Rabatt', en: '10% off' },
      redemption: { de: 'Karte zeigen', en: 'Show your card' },
      lastDay: '2026-12-25',
    },
  },
  market: { link: 'https://www.markt.example/heute' },
};

describe('UmgebungModuleComponent', () => {
  const requested: number[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    requested.length = 0;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideIcons(REGISTERED_ICONS),
        { provide: PropertyContentService, useValue: { property: () => ({ menuItems: [] }) } },
        {
          provide: GuestAssetService,
          useValue: {
            use: (id: number) => {
              requested.push(id);
              return { url: signal(`blob:${id}`), release: () => undefined };
            },
          },
        },
      ],
    });
  });

  afterEach(() => vi.useRealTimers());

  const content = (extras = EXTRAS, language = 'de', rest: object = {}) => {
    const view = {
      position: { lat: 49, lon: 12 },
      signature: { de: 'Familie Lindner', en: 'The Lindner family' },
      extras,
      ...rest,
    };
    return UMGEBUNG_MODULE.resolve(UMGEBUNG_MODULE.parse(view, 'de')!, (text) => text[language]!);
  };

  const live = (
    places: object[] = PLACES,
    rest: object = {},
    state: Partial<LiveState> = {},
  ): LiveState => ({
    data: UMGEBUNG_LIVE.parse({
      loading: false,
      loadedAt: '2026-12-20T02:10:00Z',
      timeZone: 'Europe/Berlin',
      places,
      ...rest,
    }),
    receivedAt: Date.now(),
    failed: false,
    ...state,
  });

  function render(state = live(), screen: object = content()) {
    const fixture = TestBed.createComponent(UmgebungModuleComponent);
    const root = fixture.nativeElement as HTMLElement;
    const set = (name: string, value: unknown) => {
      fixture.componentRef.setInput(name, value);
      fixture.detectChanges();
    };
    fixture.componentRef.setInput('content', screen);
    set('live', state);
    const all = (selector: string) => [...root.querySelectorAll<HTMLElement>(selector)];
    const said = (element: Element | null | undefined) =>
      element?.textContent.replace(/\s+/g, ' ').trim() ?? null;
    const tap = (selector: string, text: string) => {
      all(selector)
        .find((element) => said(element)!.includes(text))!
        .click();
      fixture.detectChanges();
    };
    return {
      fixture,
      text: () => said(root),
      setLive: (next: LiveState) => set('live', next),
      setContent: (next: object) => set('content', next),
      scroller: () => root.querySelector<HTMLElement>('.list__scroller')!,
      rows: () => all('.list__row'),
      names: () => all('.list__title b').map(said),
      head: () => said(root.querySelector('.list__head')),
      filters: () => all('.umgebung__filter').map(said),
      chosen: () => all('.umgebung__filter[aria-pressed=true]').map(said),
      choose: (name: string) => tap('.umgebung__filter', name),
      open: (name: string) => tap('.list__row', name),
      back: () => tap('.place__back', ''),
      place: () => said(root.querySelector('app-umgebung-place')),
      root,
      pass(ms: number) {
        vi.advanceTimersByTime(ms);
        fixture.detectChanges();
      },
    };
  }

  it('starts with the recommendations', () => {
    const view = render();

    expect(view.filters()).toEqual([
      'Empfehlungen',
      'Alle',
      'Restaurants',
      'Einkaufen',
      'Gesundheit',
    ]);
    expect(view.chosen()).toEqual(['Empfehlungen']);
    expect(view.head()).toBe('1 Ort · nächste zuerst');
    expect(view.names()).toEqual(['Ort inn']);
  });

  it('starts with everything without a recommendation, and stays there when one comes', () => {
    const view = render(live(), content({}));
    expect(view.filters()).toEqual(['Alle', 'Restaurants', 'Einkaufen', 'Gesundheit']);
    expect(view.chosen()).toEqual(['Alle']);

    view.setContent(content());
    expect(view.filters()[0]).toBe('Empfehlungen');
    expect(view.chosen()).toEqual(['Alle']);
  });

  it('chooses the start only once there are places', () => {
    const view = render(live([], { loading: true }, { pending: true }));

    view.setLive(live());
    expect(view.chosen()).toEqual(['Empfehlungen']);
  });

  it('keeps the filter of the guest when recommendations come and go', () => {
    const view = render(live(), content({}));
    view.choose('Restaurants');

    view.setContent(content());
    expect(view.chosen()).toEqual(['Restaurants']);
    view.setContent(content({}));
    expect(view.chosen()).toEqual(['Restaurants']);
  });

  it('lists everything with the recommended place on top', () => {
    const view = render();
    view.choose('Alle');

    expect(view.chosen()).toEqual(['Alle']);
    expect(view.head()).toBe('4 Orte · Empfehlungen zuerst, dann nächste');
    expect(view.names()).toEqual(['Ort inn', 'Ort market', 'Ort pizza', 'Ort pharmacy']);
    const [inn, market] = view.rows().map(({ textContent }) => textContent.replace(/\s+/g, ' '));
    expect(inn).toContain('Empfehlung');
    expect(inn).toContain('Gästevorteil');
    expect(inn).toContain('450 m · Restaurant · Heute 11:30–22:00');
    expect(market).toMatch(/250 m · Einkaufen ?$/);
    expect(view.text()).toContain('© OpenStreetMap-Mitwirkende (ODbL)');
  });

  it('keeps the recommended place on top in a category, and names the true order', () => {
    const view = render();

    view.choose('Restaurants');
    expect(view.names()).toEqual(['Ort inn', 'Ort pizza']);
    expect(view.head()).toBe('2 Orte · Empfehlungen zuerst, dann nächste');

    view.choose('Empfehlungen');
    expect(view.head()).toBe('1 Ort · nächste zuerst');
  });

  it('adds and removes categories, and shows what belongs to any of them', () => {
    const view = render();

    view.choose('Einkaufen');
    expect(view.chosen()).toEqual(['Einkaufen']);
    view.choose('Restaurants');
    expect(view.chosen()).toEqual(['Restaurants', 'Einkaufen']);
    expect(view.names()).toEqual(['Ort inn', 'Ort market', 'Ort pizza']);
    expect(view.root.querySelectorAll('.umgebung__tick')).toHaveLength(2);

    view.choose('Restaurants');
    expect(view.chosen()).toEqual(['Einkaufen']);
    expect(view.names()).toEqual(['Ort market']);
  });

  it.each([
    ['the recommendations', EXTRAS, 'Empfehlungen'],
    ['everything', {}, 'Alle'],
  ])('starts again with %s when the last category is removed', (_, extras, start) => {
    const view = render(live(), content(extras));
    view.choose('Restaurants');

    view.choose('Restaurants');
    expect(view.chosen()).toEqual([start]);
  });

  it('never combines everything or the recommendations with a category', () => {
    const view = render();
    for (const alone of ['Alle', 'Empfehlungen']) {
      view.choose('Restaurants');
      view.choose('Einkaufen');
      expect(view.chosen()).toEqual(['Restaurants', 'Einkaufen']);

      view.choose(alone);
      expect(view.chosen()).toEqual([alone]);
    }
  });

  it('keeps the other category when one of two loses its places, and does not choose it again', () => {
    const view = render();
    view.choose('Restaurants');
    view.choose('Einkaufen');

    view.setLive(live(PLACES.filter(({ category }) => category !== 'restaurants')));
    expect(view.chosen()).toEqual(['Einkaufen']);

    view.setLive(live());
    expect(view.chosen()).toEqual(['Einkaufen']);

    view.setLive(live(PLACES.filter(({ category }) => category !== 'shopping')));
    expect(view.chosen()).toEqual(['Empfehlungen']);
  });

  it('keeps several categories, list and place with new answers', () => {
    const view = render();
    view.choose('Restaurants');
    view.choose('Einkaufen');
    view.open('Ort market');
    const scroller = view.scroller();

    view.setLive(live([...PLACES, place('bakery', 'cafes', 100), place('kiosk', 'shopping', 50)]));
    expect(view.chosen()).toEqual(['Restaurants', 'Einkaufen']);
    expect(view.names()).toEqual(['Ort inn', 'Ort kiosk', 'Ort market', 'Ort pizza']);
    expect(view.place()).toContain('Ort market');
    expect(view.scroller()).toBe(scroller);
  });

  describe('with stops of the departures', () => {
    const STOPS = [
      stop('mitte', 300, { kind: 'bus', lines: ['1', '2A'] }),
      stop('bahnhof', 6000, { kind: 'train', lines: ['RE 5'] }),
      stop('nachts', 6500, { lines: [] }),
    ];
    const GTFS = 'Haltestellen: DELFI e.V. / gtfs.de (CC BY 4.0), gefiltert';

    it('offers them after the categories, and does not count them as places', () => {
      const view = render(live(PLACES, { stops: STOPS }));
      expect(view.filters()).toEqual([
        'Empfehlungen',
        'Alle',
        'Restaurants',
        'Einkaufen',
        'Gesundheit',
        'Bus & Bahn',
      ]);

      view.choose('Alle');
      expect(view.head()).toMatch(/^4 Orte/);
      expect(view.text()).not.toContain('Halt mitte');
      expect(view.text()).not.toContain('gtfs.de');
    });

    it('shows them with their lines, alone or together with a category', () => {
      const view = render(live(PLACES, { stops: STOPS }));
      view.choose('Bus & Bahn');
      expect(view.head()).toBe('3 Haltestellen · nächste zuerst');
      const rows = view.rows().map(({ textContent }) => textContent.replace(/\s+/g, ' ').trim());
      expect(rows).toEqual([
        'Halt mitte300 m · Haltestelle Linien 1, 2A',
        'Halt bahnhof6 km · Haltestelle Linie RE 5',
        'Halt nachts6,5 km · Haltestelle',
      ]);
      expect(view.text()).toContain(GTFS);

      view.choose('Einkaufen');
      expect(view.names()).toEqual(['Ort market', 'Halt mitte', 'Halt bahnhof', 'Halt nachts']);
      expect(view.head()).toBe('4 Orte · nächste zuerst');
    });

    it('opens one with its lines, which may come later, and the code of its spot', () => {
      const view = render(live(PLACES, { stops: [stop('mitte', 300)] }));
      view.choose('Bus & Bahn');
      view.open('Halt mitte');
      expect(view.place()).toContain('Haltestelle · 300 m Luftlinie');
      expect(view.place()).toContain('öffnet diese Stelle');
      expect(view.place()).not.toContain('Linie ');
      const opened = view.root.querySelector('app-umgebung-place');

      view.setLive(live(PLACES, { stops: STOPS }));
      const lines = [...view.root.querySelectorAll('.place__line')];
      expect(lines.map(({ textContent }) => textContent.trim())).toEqual(['1', '2A']);
      expect(view.root.querySelector('app-umgebung-place')).toBe(opened);
    });

    it('opens with them when there is nothing else, and names their source alone', () => {
      const view = render(live([], { stops: STOPS, loadedAt: null }));
      expect(view.names()).toHaveLength(3);
      expect(view.filters()).toEqual([]);
      expect(view.root.querySelector('.umgebung__source')!.textContent.trim()).toBe(GTFS);
    });

    it('goes back to the start when they are gone', () => {
      const view = render(live(PLACES, { stops: STOPS }));
      view.choose('Bus & Bahn');
      view.open('Halt mitte');

      view.setLive(live(PLACES)); // as the box answered before there were any
      expect(view.place()).toBeNull();
      expect(view.chosen()).toEqual(['Empfehlungen']);
      expect(view.filters()).not.toContain('Bus & Bahn');
    });

    it('swipes the bar to a filter once it is chosen, and only then', () => {
      const swiped: string[] = [];
      vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
        swiped.push(this.textContent!.trim());
      });
      const view = render(live(PLACES, { stops: STOPS }));
      view.choose('Einkaufen');
      view.choose('Bus & Bahn');
      view.setLive(live(PLACES, { stops: STOPS.slice(1) }));
      view.choose('Bus & Bahn');
      expect(swiped).toEqual(['Empfehlungen', 'Einkaufen', 'Bus & Bahn']);

      view.choose('Einkaufen');
      expect(swiped.at(-1)).toBe('Empfehlungen');
      vi.restoreAllMocks();
    });
  });

  it('opens a place over the list with everything that is known', () => {
    const view = render();
    view.open('Ort inn');
    const place = view.place()!;

    for (const known of [
      'Partner der Unterkunft',
      'Dorfstr. 3, 12345 Talbrunn',
      '+49 9999 12345',
      'Heute 11:30–22:00',
      'geschlossen',
      'Stand 20. Dezember 2026 · An Feiertagen oft abweichend',
      '10 % Rabatt',
      'Karte zeigen',
      '„Fragt nach $& am Kamin.“',
      'Familie Lindner',
      'Google Maps mit Route, Fotos und Bewertungen',
    ]) {
      expect(place).toContain(known);
    }
    expect(view.root.querySelectorAll('app-umgebung-place img')).toHaveLength(2);
    expect(view.root.querySelector('.umgebung__list--covered')).not.toBeNull();
  });

  it("puts today's hours, benefit and note of a place before its address", () => {
    const view = render();
    view.open('Ort inn');
    const place = view.place()!;

    const inOrder = [
      'Luftlinie',
      'Heute 11:30',
      '10 % Rabatt',
      'Fragt nach',
      'Dorfstr. 3',
      '+49 9999',
    ];
    const found = inOrder.map((text) => place.indexOf(text));
    expect(found).not.toContain(-1);
    expect(found).toEqual([...found].sort((one, other) => one - other));
  });

  it('starts each place at its top, and leaves it where the guest scrolled to', () => {
    const view = render();
    const text = () => view.root.querySelector<HTMLElement>('.place__text')!;
    view.open('Ort inn');
    const read = text();
    read.scrollTop = 120;
    // the code does not scroll away with it
    expect(read.querySelector('.place__code')).toBeNull();
    expect(view.root.querySelector('.place__code')).not.toBeNull();

    view.setLive(live());
    expect(text()).toBe(read);
    expect(read.scrollTop).toBe(120);

    view.back();
    view.open('Ort inn');
    expect(text().scrollTop).toBe(0);
  });

  it('leaves out what is not known, and names where the code leads', () => {
    const view = render();
    view.choose('Alle');
    view.open('Ort market');

    expect(view.place()).toContain('öffnet markt.example');
    expect(view.root.querySelector('app-umgebung-place img')).toBeNull();
    expect(view.place()).not.toMatch(/Heute|Feiertag|Familie Lindner|Vorteil/);
  });

  describe('with 1,000 places', () => {
    const many = Array.from({ length: 1000 }, (_, i) => place(`${i}`, 'shopping', i));

    /** jsdom has no layout: rows of 10, a list of 100. */
    function scrollable(view: ReturnType<typeof render>) {
      const scroller = view.scroller();
      Object.defineProperty(scroller, 'clientHeight', { value: 100 });
      Object.defineProperty(scroller, 'scrollHeight', { get: () => view.rows().length * 10 });
      return (top: number) => {
        scroller.scrollTop = top;
        scroller.dispatchEvent(new Event('scroll'));
        view.fixture.detectChanges();
      };
    }

    it('draws more rows only as the guest nears the end, up to the last place', () => {
      const view = render(live(many), content({}));
      const scrollTo = scrollable(view);
      expect(view.head()).toBe('1.000 Orte · nächste zuerst');
      expect(view.rows()).toHaveLength(ROWS);

      scrollTo(50);
      expect(view.rows()).toHaveLength(ROWS);

      for (let i = 0; i < 1000 / ROWS; i++) {
        scrollTo(view.rows().length * 10 - 100);
      }
      expect(view.names().at(-1)).toBe('Ort 999');
      expect(view.rows()).toHaveLength(1000);
    }, 20_000); // jsdom takes some 4 s for it

    it('asks only for the pictures of rows it has drawn', () => {
      const extras = Object.fromEntries(many.map(({ id }, i) => [id, { images: [i, i + 5000] }]));
      render(live(many), content(extras));

      expect(requested).toHaveLength(ROWS);
    });

    it('stays where it was after "Zur Liste" and new answers', () => {
      const view = render(live(many), content({}));
      scrollable(view)(350);
      const scroller = view.scroller();
      const row = view.rows()[60]!;

      view.open('Ort 60');
      view.setLive(live(many.slice(1)));
      view.back();

      expect(view.scroller()).toBe(scroller);
      expect(scroller.scrollTop).toBe(350);
      expect(view.rows()).toHaveLength(2 * ROWS);
      expect(view.rows()[59]).toBe(row);
    });
  });

  it('is not touched by the same answer', async () => {
    const view = render();
    const changes = vi.fn();
    const observer = new MutationObserver(changes);
    observer.observe(view.root, {
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    });

    view.setLive(live());
    view.setContent(content());
    await Promise.resolve();
    expect(changes).not.toHaveBeenCalled();

    view.setLive(live(PLACES.slice(1)));
    await Promise.resolve();
    expect(changes).toHaveBeenCalled();
    observer.disconnect();
  });

  it('closes the place and starts at the top with every choice of a filter', () => {
    const view = render();
    view.scroller().scrollTop = 40;
    view.open('Ort inn');

    view.choose('Einkaufen');
    expect(view.place()).toBeNull();
    expect(view.names()).toEqual(['Ort market']);
    expect(view.scroller().scrollTop).toBe(0);

    view.open('Ort market');
    view.choose('Restaurants');
    expect(view.place()).toBeNull();
  });

  it('goes back to the list, and to everything, when the last recommendation is gone', () => {
    const view = render();
    view.choose('Empfehlungen');
    view.open('Ort inn');

    view.setLive(live(PLACES.slice(1)));

    expect(view.place()).toBeNull();
    expect(view.chosen()).toEqual(['Alle']);
    expect(view.filters()).toEqual(['Alle', 'Restaurants', 'Einkaufen', 'Gesundheit']);

    view.setLive(live());
    expect(view.filters()[0]).toBe('Empfehlungen');
    expect(view.chosen()).toEqual(['Alle']);
  });

  it('keeps the places while changed content waits for its data', () => {
    const view = render();
    view.open('Ort inn');

    view.setContent(content({ ...EXTRAS, inn: { note: { de: 'Neu', en: 'New' } } }));
    view.setLive(LIVE_WAITING);
    expect(view.place()).toContain('„Neu“');

    view.setLive({ ...LIVE_WAITING, failed: true });
    expect(view.place()).toContain('„Neu“');
  });

  it('ends a benefit while the section is open', () => {
    const view = render();
    expect(view.text()).toContain('Gästevorteil');

    view.pass(DAY_MS / 2);
    expect(view.text()).not.toContain('Gästevorteil');
  });

  it("shows the manager's own places alone, without a source and what they lack", () => {
    const own = [place('own/1', 'nature', 2300)];
    const view = render(live(own, { loadedAt: null }), content({}));

    expect(view.names()).toEqual(['Ort own/1']);
    expect(view.filters()).toEqual(['Alle', 'Natur & Aussicht']);
    expect(view.text()).not.toMatch(/OpenStreetMap|geladen/);
  });

  describe('with the way of a line', () => {
    const at = (name: string, only: string | null = null) => ({ name, lat: 49, lon: 12, only });
    const WAY = {
      points: [at('Nord'), at('Ring', 'Süd'), at('Halt mitte'), at('Süd')],
      here: 2,
      legs: [
        { from: 0, to: 1 },
        { from: 1, to: 2 },
        { from: 2, to: 3 },
        { from: 0, to: 2 },
      ],
      ends: [0, 3],
      varies: false,
    };
    const STOPS = [stop('mitte', 300, { lines: ['1', '2A'] })];
    const GONE = { offline: true, failed: true };
    const basic = (state: Partial<LiveState> = {}) => live(PLACES, { stops: STOPS }, state);
    const answer = (
      line: string,
      route: object | null,
      state: Partial<LiveState> = {},
      stops: object[] = STOPS,
    ) => live(PLACES, { stops, route }, { query: { stop: 'mitte', line }, ...state });

    /** The stop is open. */
    function atStop(state = basic()) {
      const view = render(state);
      const narrow = vi.fn();
      view.fixture.componentRef.setInput('narrow', narrow);
      view.choose('Bus & Bahn');
      view.open('Halt mitte');
      const texts = (selector: string) =>
        [...view.root.querySelectorAll(selector)].map((it) =>
          it.textContent!.replace(/\s+/g, ' ').trim(),
        );
      return {
        ...view,
        asked: () => narrow.mock.lastCall?.[0] as unknown,
        line: (name: string) => {
          const buttons = [...view.root.querySelectorAll<HTMLButtonElement>('.place__line')];
          buttons.find((it) => it.textContent!.trim() === name)!.click();
          view.fixture.detectChanges();
        },
        stops: () => texts('.route__stop'),
        notes: () => texts('.route__note'),
        route: () => texts('app-umgebung-route').join() || null,
        toStop() {
          view.root.querySelector<HTMLElement>('.route__back')!.click();
          view.fixture.detectChanges();
        },
      };
    }
    /** An answer waits for the spinner. */
    const settled = (view: ReturnType<typeof atStop>, state: LiveState) => {
      view.setLive(state);
      view.pass(1000);
    };

    it('asks for it with a tap on the line, waits in place, and goes back to the stop', () => {
      const view = atStop();
      expect(view.asked()).toEqual({});

      view.line('2A');
      expect(view.asked()).toEqual({ stop: 'mitte', line: '2A' });
      expect(view.route()).toContain('Linienweg wird geladen');
      expect(view.place()).toBeNull();
      expect(view.chosen()).toEqual(['Bus & Bahn']);

      settled(view, answer('2A', WAY));
      expect(view.stops()).toEqual(['Nord', 'Ring nur Richtung Süd', 'Halt mitte', 'Süd']);
      expect(view.root.querySelector('.route__stop[aria-current]')!.textContent).toContain('mitte');
      expect(view.root.querySelectorAll('.route__stop--end')).toHaveLength(2);
      expect(view.route()).toContain('Nord – Süd');
      expect(view.notes()).toEqual([]);
      expect(view.text()).toContain('gtfs.de');
      // nothing is drawn
      expect(view.route()).not.toContain('schematisch');

      view.toStop();
      expect(view.asked()).toEqual({});
      expect(view.place()).toContain('Halt mitte');
    });

    it('never shows the way of another line', () => {
      const view = atStop();
      view.line('1');
      settled(view, answer('1', WAY));
      view.toStop();
      view.line('2A');
      view.pass(1000);
      expect(view.route()).toContain('Linienweg wird geladen');
      expect(view.stops()).toEqual([]);
    });

    it('says so when it fails or is not known, and shows it once it is there', () => {
      const view = atStop();
      view.line('1');
      for (const without of [basic({ failed: true }), answer('1', null)]) {
        settled(view, without);
        expect(view.route()).toContain('Linienweg gerade nicht verfügbar');
      }
      settled(view, answer('1', WAY));
      expect(view.stops()).toHaveLength(4);
    });

    it('locks the lines without the box', () => {
      const view = atStop(basic(GONE));
      const lines = [...view.root.querySelectorAll<HTMLButtonElement>('.place__line')];
      expect(lines.map(({ disabled }) => disabled)).toEqual([true, true]);
      expect(view.root.querySelectorAll(':disabled')).toHaveLength(2);

      view.setLive(basic());
      expect(view.root.querySelector(':disabled')).toBeNull();
    });

    it('keeps an open way when the box goes, and gives up one that has not come', () => {
      const view = atStop();
      view.line('1');
      settled(view, basic(GONE));
      expect(view.route()).toContain('gerade nicht verfügbar');

      settled(view, answer('1', WAY));
      settled(view, answer('1', WAY, GONE));
      expect(view.stops()).toHaveLength(4);
      view.toStop();
      expect(view.place()).toContain('Halt mitte');
    });

    it('follows a new timetable, and keeps the way while the box reads it in', () => {
      const view = atStop();
      view.line('1');
      settled(view, answer('1', WAY));

      settled(view, answer('1', null, {}, [stop('mitte', 300, { lines: null })]));
      expect(view.stops()).toHaveLength(4);
      settled(view, answer('1', { ...WAY, points: [...WAY.points.slice(0, 3), at('West')] }));
      expect(view.stops().at(-1)).toBe('West');
      settled(view, answer('1', null, {}, [stop('mitte', 300, { lines: ['2A'] })]));
      expect(view.route()).toContain('gerade nicht verfügbar');
    });

    it('is closed by another filter and with its stop', () => {
      const view = atStop();
      view.line('1');
      settled(view, answer('1', WAY));
      view.choose('Einkaufen');
      expect(view.route()).toBeNull();
      expect(view.place()).toBeNull();
      expect(view.asked()).toEqual({});

      view.open('Halt mitte');
      view.line('1');
      settled(view, live(PLACES));
      expect(view.route()).toBeNull();
      expect(view.asked()).toEqual({});
    });

    it('says what the picture leaves out', () => {
      const view = atStop();
      view.line('1');
      const points = [at('Nord'), at('Ring'), at('Halt mitte', 'Süd'), at('Süd')];
      settled(view, answer('1', { ...WAY, points, varies: true }));
      expect(view.notes()).toEqual([
        'An dieser Haltestelle hält die Linie nur Richtung Süd. Zu sehen ist nur dieser Weg.',
        'Viele Fahrten nehmen einen anderen Weg. Den Weg jeder Fahrt zeigen die Abfahrten.',
      ]);
    });

    it('shows a ring line from its one end back to it', () => {
      const view = atStop();
      view.line('1');
      const points = [at('Nord'), at('Ring', 'Nord'), at('Halt mitte'), at('Nord')];
      settled(view, answer('1', { ...WAY, points, ends: [0] }));

      expect(view.route()).toContain('Ringlinie ab Nord');
      expect(view.stops()).toEqual(['Nord', 'Ring nur in einer Richtung', 'Halt mitte', 'Nord']);
      expect(view.root.querySelectorAll('.route__stop--end')).toHaveLength(2);
    });
  });

  it('says that more places are being loaded, but not without the box', () => {
    const loading = (state: Partial<LiveState>) =>
      live(PLACES, { loading: true, loadedAt: null }, { pending: true, ...state });
    const view = render(loading({}));
    view.choose('Alle');
    expect(view.text()).toContain('Weitere Orte werden geladen');

    view.setLive(loading({ offline: true }));
    expect(view.text()).not.toContain('Weitere Orte');
    expect(view.names()).toHaveLength(4);
  });

  it('says what is the matter once all places are gone', () => {
    const view = render();
    view.choose('Alle');

    view.setLive(live([], { loading: true }, { pending: true }));
    expect(view.text()).toBe('Wird geladen …');
    view.setLive(live([]));
    expect(view.text()).toBe('Umgebung gerade nicht verfügbar');
    view.setLive({ data: null, receivedAt: NOW, failed: false });
    expect(view.text()).toBe('Umgebung gerade nicht verfügbar');
    view.setLive(live());
    expect(view.names()).toHaveLength(4);
  });

  it('locks nothing without the box', () => {
    const view = render(live(PLACES, {}, { offline: true }));
    view.choose('Restaurants');
    view.open('Ort inn');

    expect(view.place()).toContain('Ort inn');
    expect(view.root.querySelector(':disabled')).toBeNull();
  });

  it('changes the language in place', () => {
    const view = render();
    view.open('Ort inn');

    view.setContent(content(EXTRAS, 'en'));

    expect(view.filters()).toEqual(['Our tips', 'All', 'Restaurants', 'Shopping', 'Health']);
    expect(view.place()).toContain('“Ask for the fireplace.”');
    expect(view.place()).toContain('As of 20 December 2026');
  });

  it('forgets every choice when it is left', () => {
    const first = render();
    first.choose('Restaurants');
    first.open('Ort inn');
    first.fixture.destroy();
    vi.advanceTimersByTime(100); // Angular's own
    expect(vi.getTimerCount()).toBe(0);

    const second = render();
    expect(second.chosen()).toEqual(['Empfehlungen']);
    expect(second.place()).toBeNull();
  });
});
