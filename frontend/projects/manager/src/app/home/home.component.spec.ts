import { TestBed } from '@angular/core/testing';
import { RouterTestingHarness } from '@angular/router/testing';
import type { HomeCatalogueDto, WidgetConfigDto } from '@gxp/api-client';
import { beforeEach, describe, expect, it } from 'vitest';

import { HouseStore } from '../core/house/house.store';
import { TextService } from '../core/i18n/text.service';
import { Box, provideApp } from '../testing/box';
import { OFFERED, section } from '../testing/guest-screen';
import { Panel, textsOf } from '../testing/panel';

const CARDS = '/api/manager/action-cards';
const WIDGETS = '/api/manager/widgets';
const SECTIONS = [
  section('home', 'Home', 0),
  section('info', 'Info', 1),
  section('nearby', 'Umgebung', 2),
  section('wifi', 'WLAN', 3),
  section('bus', 'Busse', 4),
  section('weather', 'Wetter', 5, 'missing'),
];
const CHECK_OUT = { module: 'info', card: 'check-out' };
const WIFI = { module: 'wifi', card: 'join' };
const BUS: WidgetConfigDto = {
  module: 'bus',
  widget: 'departures',
  settings: { stop: ['Markt'], lines: ['7'] },
};
const TODAY = { module: 'weather', widget: 'today', settings: {} };

describe('HomeComponent', () => {
  let harness: RouterTestingHarness;
  let box: Box;
  let cards: Panel;
  let widgets: Panel;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideApp() });
    TestBed.inject(TextService).choose('de');
    box = new Box();
    await box.loginAs('lisa');
    const house = TestBed.inject(HouseStore).load();
    await box.answerHouse([{ id: 2, code: '2', displayName: 'Suite' }]);
    await house;
    harness = await RouterTestingHarness.create();
    cards = new Panel(harness, box, 'cards');
    widgets = new Panel(harness, box, 'widgets');
  });

  async function answerCatalogues(off: string[], offered: HomeCatalogueDto): Promise<void> {
    box.answer(await box.request('GET', '/api/manager/home-catalogue'), offered);
    box.answer(await box.request('GET', '/api/manager/menu/catalogue'), SECTIONS);
    box.answer(
      await box.request('GET', '/api/manager/menu-config'),
      off.map((menuItemKey) => ({ menuItemKey, enabled: false })),
    );
  }

  async function open({
    chosen = [CHECK_OUT] as object[],
    shown = [BUS] as WidgetConfigDto[],
    off = [] as string[],
    offered = OFFERED,
  } = {}): Promise<void> {
    await harness.navigateByUrl('/home');
    await answerCatalogues(off, offered);
    box.answer(await box.request('GET', CARDS), chosen, { ETag: '"c1"' });
    box.answer(await box.request('GET', WIDGETS), shown, { ETag: '"w1"' });
    await cards.settled();
  }

  const names = (list: string) => textsOf(`app-arrange-list[name=${list}] .name`);
  const row = (id: string) => document.getElementById(`${id}-switch`)!.closest('li')!;
  const notes = (id: string) =>
    [...row(id).querySelectorAll('.note')].map((note) =>
      note.textContent!.replace(/\s+/g, ' ').trim(),
    );

  async function toggle(panel: Panel, key: string): Promise<void> {
    panel.field(`${key}-switch`).click();
    await panel.settled();
  }

  async function answerPut(url: string, version: string) {
    const request = await box.request('PUT', url);
    box.answer(request, request.request.body, { ETag: version });
    await cards.settled();
    return request.request;
  }

  it('puts what is switched on at the end of the others and saves the order', async () => {
    await open();
    expect(names('cards')).toEqual(['Check-out', 'Gäste-WLAN', 'Regeln', 'Tipps', 'Essen']);
    await toggle(cards, 'nearby/food');
    await toggle(cards, 'wifi/join');
    cards.field('wifi/join-handle').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    await cards.settled();
    expect(names('cards')).toEqual(['Check-out', 'Gäste-WLAN', 'Essen', 'Regeln', 'Tipps']);

    await cards.press('Speichern');
    const { headers, body } = await answerPut(CARDS, '"c2"');
    expect(headers.get('If-Match')).toBe('"c1"');
    expect(body).toEqual([CHECK_OUT, WIFI, { module: 'nearby', card: 'food' }]);
    // nothing was changed there
    expect(box.open(WIDGETS)).toBe(0);
    expect(textsOf('app-save-bar [role=status]')).toEqual(['Gespeichert.']);
  });

  it('keeps what is chosen while it is saving, as not saved yet', async () => {
    await open();
    await toggle(cards, 'nearby/food');
    await cards.press('Speichern');
    const saving = await box.request('PUT', CARDS);
    await toggle(cards, 'wifi/join');
    box.answer(saving, saving.request.body, { ETag: '"c2"' });
    await cards.settled();
    const both = [CHECK_OUT, { module: 'nearby', card: 'food' }];
    expect(saving.request.body).toEqual(both);
    expect(names('cards').slice(0, 3)).toEqual(['Check-out', 'Essen', 'Gäste-WLAN']);
    expect(textsOf('app-save-bar [role=status]')).toEqual(['Ungespeicherte Änderungen']);

    await cards.press('Speichern');
    const { headers, body } = await answerPut(CARDS, '"c3"');
    expect(headers.get('If-Match')).toBe('"c2"');
    expect(body).toEqual([...both, WIFI]);
    expect(textsOf('app-save-bar [role=status]')).toEqual(['Gespeichert.']);
  });

  it('has room for four cards', async () => {
    await open({
      chosen: [
        CHECK_OUT,
        WIFI,
        { module: 'info', card: 'rules' },
        { module: 'nearby', card: 'tips' },
      ],
    });
    expect(cards.field('nearby/food-switch').disabled).toBe(true);
    expect(notes('cards-nearby/food').at(-1)).toContain('Mehr als 4 passen nicht');

    await toggle(cards, 'info/rules');
    expect(cards.field('nearby/food-switch').disabled).toBe(false);
  });

  it('leads to the menu where the section is off, and says where nothing is set up', async () => {
    await open({ off: ['wifi'] });

    expect(cards.field('wifi/join-switch').disabled).toBe(true);
    expect(notes('cards-wifi/join')).toEqual(['Der Bereich WLAN ist nicht im Menü. Zum Menü']);
    expect(row('cards-wifi/join').querySelector('a')!.getAttribute('href')).toBe('/menu');
    expect(notes('widgets-weather/today')).toEqual([
      'Führt zu Wetter',
      'In Wetter ist noch nichts eingerichtet. Einrichten',
    ]);
    expect(widgets.field('weather/today-switch').disabled).toBe(false);
  });

  it('sets the start values, whose choices depend on each other', async () => {
    await open({ shown: [BUS, TODAY] });
    expect(notes('widgets-bus/departures')).toEqual(['Haltestelle: Markt · Linien: 7']);
    const choices = () => textsOf('app-widget-settings .choice');
    const choose = async (value: string) => {
      document.querySelector<HTMLInputElement>(`app-widget-settings [value="${value}"]`)!.click();
      await widgets.settled();
    };

    await widgets.press('Einstellen');
    expect(choices()).toEqual(['Markt', 'Bahnhof', '2', '7']);
    await choose('Bahnhof');
    expect(choices()).toEqual(['Markt', 'Bahnhof', '2', '9']);
    await choose('9');
    await widgets.press('Übernehmen');
    expect(notes('widgets-bus/departures')).toEqual(['Haltestelle: Bahnhof · Linien: 9']);

    await widgets.press('Speichern');
    expect((await answerPut(WIDGETS, '"w2"')).body).toEqual([
      { ...BUS, settings: { stop: ['Bahnhof'], lines: ['9'] } },
      TODAY,
    ]);
  });

  it('keeps start values while the box does not know the choices', async () => {
    const [bus, today] = OFFERED.widgets;
    const [stop, lines] = bus!.fields!;
    const unknown = { ...bus!, fields: [stop!, { ...lines!, choices: null }] };
    await open({ offered: { ...OFFERED, widgets: [unknown, today!] } });
    expect(notes('widgets-bus/departures')).toContain(
      'Einstellbar, sobald die Box die Auswahl kennt.',
    );
    expect(widgets.field('bus/departures-action')).toBeNull();

    await toggle(widgets, 'weather/today');
    await toggle(widgets, 'bus/departures');
    await toggle(widgets, 'bus/departures');
    await widgets.press('Speichern');
    expect((await answerPut(WIDGETS, '"w2"')).body).toEqual([
      { module: 'weather', widget: 'today' },
      BUS,
    ]);
  });

  it('keeps only what the box refused unsaved', async () => {
    await open();
    await toggle(cards, 'wifi/join');
    await toggle(widgets, 'weather/today');
    await cards.press('Speichern');
    box.refuse(await box.request('PUT', CARDS), 409, 'target-disabled', {}, [
      { scope: 'room:2', reference: 'wifi/join' },
    ]);
    await answerCatalogues([], OFFERED);
    await answerPut(WIDGETS, '"w2"');

    expect(textsOf('app-form-alerts')[0]).toContain('nicht überall eingeschaltet');
    expect(notes('cards-wifi/join').at(-1)).toBe('Hier ist der Bereich ausgeschaltet: Suite');
    expect(row('cards-wifi/join').querySelector('a')!.getAttribute('href')).toBe('/rooms/2/menu');
    expect(textsOf('app-save-bar [role=status]')).toEqual(['Ungespeicherte Änderungen']);

    await cards.press('Speichern');
    expect((await answerPut(CARDS, '"c2"')).body).toEqual([CHECK_OUT, WIFI]);
    expect(box.open(WIDGETS)).toBe(0);
    expect(textsOf('app-save-bar [role=status]')).toEqual(['Gespeichert.']);
  });

  it('loads only the part again that somebody else saved', async () => {
    await open();
    await toggle(cards, 'wifi/join');
    await toggle(widgets, 'weather/today');
    await cards.press('Speichern');
    box.refuse(await box.request('PUT', CARDS), 412, 'changed-meanwhile');
    box.refuse(await box.request('PUT', WIDGETS), 500, 'x');
    await cards.settled();

    await cards.press('Neuen Stand laden');
    box.answer(await box.request('GET', CARDS), [WIFI], { ETag: '"c3"' });
    await cards.settled();
    expect(names('cards')[0]).toBe('Gäste-WLAN');
    expect(widgets.field('weather/today-switch').getAttribute('aria-checked')).toBe('true');
  });

  it('does not send back what no module offers any more', async () => {
    await open({ chosen: [{ module: 'info', card: 'former' }, CHECK_OUT] });
    await toggle(cards, 'wifi/join');
    await cards.press('Speichern');
    expect((await box.request('PUT', CARDS)).request.body).toEqual([CHECK_OUT, WIFI]);
  });

  describe('of a room', () => {
    const OWN_CARDS = '/api/manager/rooms/2/own-cards';
    const OWN_WIDGETS = '/api/manager/rooms/2/own-widgets';

    async function openRoom({
      ownCards = null as object[] | null,
      ownWidgets = null as object[] | null,
      hidden = [] as string[],
      off = [] as string[],
    } = {}): Promise<void> {
      await harness.navigateByUrl('/rooms/2/home');
      await answerCatalogues(off, OFFERED);
      box.answer(
        await box.request('GET', '/api/manager/rooms/2/menu-config'),
        hidden.map((menuItemKey) => ({ menuItemKey, enabled: false })),
      );
      box.answer(await box.request('GET', CARDS), [CHECK_OUT, WIFI]);
      box.answer(await box.request('GET', WIDGETS), [BUS]);
      box.answer(await box.request('GET', OWN_CARDS), { own: ownCards }, { ETag: '"r1"' });
      box.answer(await box.request('GET', OWN_WIDGETS), { own: ownWidgets }, { ETag: '"s1"' });
      await cards.settled();
    }

    async function take(panel: Panel, source: string): Promise<void> {
      panel.field(`source-${source}`).click();
      await panel.settled();
    }

    const state = () => textsOf('app-save-bar [role=status]')[0];

    it('shows what the house has, and changes nothing there', async () => {
      await openRoom();
      expect(textsOf('h1')).toEqual(['Startseite: Suite']);
      expect(cards.field('source-house').checked).toBe(true);
      expect(names('cards')).toEqual(['Check-out', 'Gäste-WLAN']);
      expect(document.querySelector('app-arrange-list [role=switch]')).toBeNull();
      expect(state()).toBe('');
    });

    it('begins an own choice with that of the house', async () => {
      await openRoom();
      await take(cards, 'own');
      await toggle(cards, 'info/check-out');
      await cards.press('Speichern');
      const { headers, body } = await answerPut(OWN_CARDS, '"r2"');
      expect(headers.get('If-Match')).toBe('"r1"');
      expect(body).toEqual({ own: [WIFI] });
      expect(box.open(OWN_WIDGETS)).toBe(0);
      expect(state()).toBe('Gespeichert.');
    });

    it('tells apart nothing at all and what the house has', async () => {
      await openRoom({ ownCards: [WIFI], ownWidgets: [] });
      expect(widgets.field('source-none').checked).toBe(true);
      expect(names('widgets')).toEqual([]);

      await take(cards, 'none');
      await take(widgets, 'house');
      expect(names('widgets')).toEqual(['Abfahrten']);
      await cards.press('Speichern');
      expect((await answerPut(OWN_CARDS, '"r2"')).body).toEqual({ own: [] });
      expect((await answerPut(OWN_WIDGETS, '"s2"')).body).toEqual({ own: null });
    });

    it('has nothing to save when somebody comes back to what it was', async () => {
      await openRoom({ ownCards: [WIFI] });
      await take(cards, 'house');
      await take(cards, 'none');
      expect(state()).toBe('Ungespeicherte Änderungen');
      await take(cards, 'own');
      expect(names('cards')[0]).toBe('Gäste-WLAN');
      expect(state()).toBe('');
    });

    it('takes over nothing of a section that is hidden here, and leads to the menu', async () => {
      await openRoom({ hidden: ['wifi'], ownCards: [], off: ['nearby'] });
      await take(cards, 'own');
      expect(cards.field('info/check-out-switch').getAttribute('aria-checked')).toBe('true');
      expect(cards.field('wifi/join-switch').getAttribute('aria-checked')).toBe('false');
      expect(cards.field('wifi/join-switch').disabled).toBe(true);
      expect(notes('cards-wifi/join')).toEqual([
        'Der Bereich WLAN ist im Menü dieses Zimmers ausgeblendet. Zum Menü',
      ]);
      expect(row('cards-wifi/join').querySelector('a')!.getAttribute('href')).toBe('/rooms/2/menu');
      // that is the house's
      expect(row('cards-nearby/tips').querySelector('a')!.getAttribute('href')).toBe('/menu');
    });
  });
});
