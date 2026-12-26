import { TestBed } from '@angular/core/testing';
import { RouterTestingHarness } from '@angular/router/testing';
import type { MenuItemConfigEntryDto, MenuItemUseDto } from '@gxp/api-client';
import { beforeEach, describe, expect, it } from 'vitest';

import { HouseStore } from '../core/house/house.store';
import { TextService } from '../core/i18n/text.service';
import { Box, provideApp } from '../testing/box';
import { OFFERED, section } from '../testing/guest-screen';
import { Panel, textsOf } from '../testing/panel';

const URL = '/api/manager/menu-config';
const CARD: MenuItemUseDto = { kind: 'card', name: 'join' };
const CARD_IN_ROOM: MenuItemUseDto = { ...CARD, roomId: 2 };

function catalogue(wifiUsedBy: MenuItemUseDto[] = []) {
  return [
    section('home', 'Home', 0),
    section('info', 'Info', 1),
    section('nearby', 'Umgebung', 2),
    section('lights', 'Smart Home', 3, 'placeholder'),
    section('wifi', 'WLAN', 4, 'missing', wifiUsedBy),
    section('bus', 'Abfahrten', 5),
  ];
}

const ROOMS = [
  { id: 2, code: '2', displayName: 'Suite' },
  { id: 3, code: '3', displayName: 'Scheune' },
];

describe('MenuComponent', () => {
  let harness: RouterTestingHarness;
  let box: Box;
  let panel: Panel;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideApp() });
    TestBed.inject(TextService).choose('de');
    box = new Box();
    await box.loginAs('lisa');
    const house = TestBed.inject(HouseStore).load();
    await box.answerHouse(ROOMS);
    await house;
    harness = await RouterTestingHarness.create();
    panel = new Panel(harness, box, 'menu');
  });

  async function answerCatalogues(sections: object[]): Promise<void> {
    box.answer(await box.request('GET', '/api/manager/menu/catalogue'), sections);
    box.answer(await box.request('GET', '/api/manager/home-catalogue'), OFFERED);
  }

  async function open(config: MenuItemConfigEntryDto[] = [], sections = catalogue()) {
    await harness.navigateByUrl('/menu');
    await answerCatalogues(sections);
    box.answer(await box.request('GET', URL), config, { ETag: '"v1"' });
    await panel.settled();
  }

  const names = () => textsOf('.name');
  const row = (key: string) => document.getElementById(`menu-${key}-switch`)!.closest('li')!;
  const notes = (key: string) =>
    [...row(key).querySelectorAll('.note')].map((note) =>
      note.textContent!.replace(/\s+/g, ' ').trim(),
    );
  const isOn = (key: string) => panel.field(`${key}-switch`).getAttribute('aria-checked');
  const underLine = () =>
    row(
      document
        .querySelector('.line')!
        .closest('li')!
        .querySelector('[role=switch]')!
        .id.replace(/^menu-(.*)-switch$/, '$1'),
    ).querySelector('.name')!.textContent;

  async function toggle(key: string): Promise<void> {
    panel.field(`${key}-switch`).click();
    await panel.settled();
  }
  async function step(key: string, arrow: 'ArrowUp' | 'ArrowDown'): Promise<void> {
    panel.field(`${key}-handle`).dispatchEvent(new KeyboardEvent('keydown', { key: arrow }));
    await panel.settled();
  }
  const saveBar = () => textsOf('app-save-bar [role=status]')[0];

  it('begins "Mehr" after the fourth section that is on, and moves the line along', async () => {
    await open([{ menuItemKey: 'lights', enabled: false }]);
    expect(names()).toEqual(['Home', 'Info', 'Umgebung', 'WLAN', 'Abfahrten', 'Smart Home']);
    expect(document.querySelector('.line')).toBeNull();

    await toggle('lights');
    expect(underLine()).toBe('WLAN');
    await step('lights', 'ArrowUp');
    await step('lights', 'ArrowUp');
    expect(names()).toEqual(['Home', 'Info', 'Umgebung', 'Smart Home', 'WLAN', 'Abfahrten']);
    expect(underLine()).toBe('Smart Home');
  });

  it('puts what is off below the rest, but only at first and once it is saved', async () => {
    await open([{ menuItemKey: 'info', enabled: false }]);
    expect(names()).toEqual(['Home', 'Umgebung', 'Smart Home', 'WLAN', 'Abfahrten', 'Info']);
    expect(saveBar()).toBe('');

    await toggle('nearby');
    expect(names()).toEqual(['Home', 'Umgebung', 'Smart Home', 'WLAN', 'Abfahrten', 'Info']);
    await panel.press('Speichern');
    const request = await box.request('PUT', URL);
    expect(request.request.body).toEqual([
      { menuItemKey: 'info', enabled: false },
      { menuItemKey: 'nearby', enabled: false },
    ]);
    box.answer(request, request.request.body, { ETag: '"v2"' });
    await panel.settled();
    expect(names()).toEqual(['Home', 'Smart Home', 'WLAN', 'Abfahrten', 'Info', 'Umgebung']);
    expect(saveBar()).toBe('Gespeichert.');
  });

  it('gives what is switched on again the place where the page shows it', async () => {
    await open([{ menuItemKey: 'info', enabled: false }]);
    await toggle('info');
    await panel.press('Speichern');
    const request = await box.request('PUT', URL);
    expect(request.request.body).toEqual([
      { menuItemKey: 'nearby', sortIndex: 1 },
      { menuItemKey: 'lights', sortIndex: 2 },
      { menuItemKey: 'wifi', sortIndex: 3 },
      { menuItemKey: 'bus', sortIndex: 4 },
      { menuItemKey: 'info', sortIndex: 5 },
    ]);
    box.answer(request, request.request.body, { ETag: '"v2"' });
    await panel.settled();
    expect(names()).toEqual(['Home', 'Umgebung', 'Smart Home', 'WLAN', 'Abfahrten', 'Info']);
    expect(saveBar()).toBe('Gespeichert.');
  });

  it('has nothing to save once everything is as before, and undoes the rest', async () => {
    await open([{ menuItemKey: 'info', enabled: false }]);
    await toggle('info');
    await toggle('info');
    expect(saveBar()).toBe('');

    await step('wifi', 'ArrowUp');
    expect(saveBar()).toBe('Ungespeicherte Änderungen');
    await step('wifi', 'ArrowDown');
    expect(saveBar()).toBe('');

    await toggle('nearby');
    await step('bus', 'ArrowUp');
    await panel.press('Verwerfen');
    expect(names()).toEqual(['Home', 'Umgebung', 'Smart Home', 'WLAN', 'Abfahrten', 'Info']);
    expect(isOn('nearby')).toBe('true');
    expect(saveBar()).toBe('');
  });

  it('says where guests only find a placeholder, and keeps Home', async () => {
    await open([{ menuItemKey: 'lights', enabled: false }]);

    expect(notes('lights')).toEqual(['Noch ohne Inhalt, Gäste sähen eine Platzhalterseite']);
    expect(notes('wifi')).toEqual(['Noch nicht eingerichtet, Gäste sehen eine Platzhalterseite']);
    expect(notes('home')).toEqual(['Immer sichtbar']);
    expect(panel.field('home-switch').disabled).toBe(true);
    expect(panel.field('home-handle')).toBeNull();
  });

  it('saves only what differs from the catalogue', async () => {
    await open([{ menuItemKey: 'lights', enabled: false }]);
    await panel.press('Umbenennen'); // the last one
    panel.type('name', 'Busse');
    document.querySelector<HTMLInputElement>('[aria-label=Straßenbahn]')!.click();
    await panel.press('Übernehmen');
    expect(names().at(-2)).toBe('Busse');
    expect(notes('bus')).toEqual(['Eigener Name für „Abfahrten“']);

    await panel.press('Speichern');
    const request = await box.request('PUT', URL);
    expect(request.request.headers.get('If-Match')).toBe('"v1"');
    expect(request.request.body).toEqual([
      { menuItemKey: 'lights', enabled: false },
      { menuItemKey: 'bus', iconOverride: 'phosphorTram', label: { de: 'Busse' } },
    ]);
    box.answer(request, request.request.body, { ETag: '"v2"' });
    await panel.settled();
    expect(textsOf('app-save-bar [role=status]')).toEqual(['Gespeichert.']);

    await panel.press('Umbenennen');
    await panel.press('Ursprünglichen Namen und Symbol nehmen');
    await panel.press('Übernehmen');
    await panel.press('Speichern');
    expect((await box.request('PUT', URL)).request.body).toEqual([
      { menuItemKey: 'lights', enabled: false },
    ]);
  });

  it('keeps what is switched while it is saving, as not saved yet', async () => {
    await open();
    await toggle('lights');
    await panel.press('Speichern');
    const saving = await box.request('PUT', URL);
    await toggle('bus');
    box.answer(saving, saving.request.body, { ETag: '"v2"' });
    await panel.settled();
    expect(saving.request.body).toEqual([{ menuItemKey: 'lights', enabled: false }]);
    expect(isOn('bus')).toBe('false');
    expect(textsOf('app-save-bar [role=status]')).toEqual(['Ungespeicherte Änderungen']);
    expect(names()).toEqual(['Home', 'Info', 'Umgebung', 'Smart Home', 'WLAN', 'Abfahrten']);

    await panel.press('Speichern');
    const { headers, body } = (await box.request('PUT', URL)).request;
    expect(headers.get('If-Match')).toBe('"v2"');
    expect(body).toEqual([
      { menuItemKey: 'lights', enabled: false },
      { menuItemKey: 'bus', enabled: false },
    ]);
  });

  it('names what leads to a section, and leads there instead of switching it off', async () => {
    await open([], catalogue([CARD, CARD_IN_ROOM]));
    expect(notes('wifi')).toContain(
      'Auf der Startseite: Karte „Gäste-WLAN“ und Karte „Gäste-WLAN“ im Zimmer Suite',
    );

    await toggle('wifi');
    expect(isOn('wifi')).toBe('true');
    expect(row('wifi').querySelector('[role=alert]')!.textContent).toContain('erst abschalten');
    expect([...row('wifi').querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual(
      ['/home', '/rooms/2/home'],
    );

    // the card was switched off elsewhere meanwhile
    await answerCatalogues(catalogue());
    await panel.settled();
    await toggle('wifi');
    expect(isOn('wifi')).toBe('false');
  });

  it('shows what the box refuses because a room has a card of the section', async () => {
    await open();
    await toggle('wifi');
    await panel.press('Speichern');
    box.refuse(await box.request('PUT', URL), 409, 'menu-item-on-home-screen', {}, [
      { scope: 'room:2', reference: 'wifi/join' },
    ]);
    await answerCatalogues(catalogue([CARD_IN_ROOM]));
    await panel.settled();

    expect(textsOf('app-form-alerts')[0]).toContain('Nicht gespeichert');
    expect(notes('wifi').at(-1)).toContain('ausgeschaltet ist: Suite');
    expect(textsOf('app-save-bar [role=status]')).toEqual(['Ungespeicherte Änderungen']);
  });

  it('names the rooms that have a section of their own accord', async () => {
    await open();
    await toggle('wifi');
    await panel.press('Speichern');
    box.refuse(await box.request('PUT', URL), 409, 'menu-item-enabled-by-rooms', {}, [
      { scope: 'room:2', reference: 'wifi' },
    ]);
    await panel.settled();

    expect(notes('wifi').at(-1)).toContain('eigens eingeschaltet ist: Suite');
    expect(row('wifi').querySelector('a:last-of-type')!.getAttribute('href')).toContain(
      '/rooms#room-2',
    );
  });

  it('overwrites nothing that somebody else saved', async () => {
    await open();
    await toggle('wifi');
    await panel.press('Speichern');
    box.refuse(await box.request('PUT', URL), 412, 'changed-meanwhile');
    await panel.settled();
    expect(textsOf('app-form-alerts')[0]).toContain('Jemand anderes');

    await panel.press('Neuen Stand laden');
    await answerCatalogues(catalogue());
    box.answer(await box.request('GET', URL), [{ menuItemKey: 'info', enabled: false }], {
      ETag: '"v2"',
    });
    await panel.settled();
    expect([isOn('info'), isOn('wifi')]).toEqual(['false', 'true']);
  });

  it('says in which rooms it is different', async () => {
    await open();
    expect(document.querySelector('app-deviating-rooms p')).toBeNull();
    box.answer(await box.request('GET', '/api/manager/room-overrides'), [
      { roomId: 2, menu: [{ menuItemKey: 'info', enabled: false }] },
      { roomId: 3, menu: [], cards: [] },
    ]);
    await panel.settled();

    expect(textsOf('app-deviating-rooms p')).toEqual(['Anders in 1 Zimmer: Suite']);
    expect(document.querySelector('app-deviating-rooms a')!.getAttribute('href')).toBe(
      '/rooms/2/menu',
    );
  });

  describe('of a room', () => {
    const ROOM_URL = '/api/manager/rooms/2/menu-config';
    /** Of the property: another order and name, and a section that is off. */
    const HOUSE: MenuItemConfigEntryDto[] = [
      { menuItemKey: 'nearby', sortIndex: 1, label: { de: 'Tipps' } },
      { menuItemKey: 'info', sortIndex: 2 },
      { menuItemKey: 'lights', enabled: false },
    ];

    async function openRoom(
      own: MenuItemConfigEntryDto[] = [],
      { sections = catalogue(), overrides = [] as object[] } = {},
    ): Promise<void> {
      await harness.navigateByUrl('/rooms/2/menu');
      await answerCatalogues(sections);
      box.answer(await box.request('GET', URL), HOUSE);
      box.answer(await box.request('GET', '/api/manager/room-overrides'), overrides);
      box.answer(await box.request('GET', ROOM_URL), own, { ETag: '"r1"' });
      await panel.settled();
    }

    async function saved(): Promise<unknown> {
      await panel.press('Speichern');
      const request = await box.request('PUT', ROOM_URL);
      expect(request.request.headers.get('If-Match')).toBe('"r1"');
      return request.request.body;
    }

    const order = () => textsOf('.order')[0];

    it('begins with what the house has, and saves only what is different here', async () => {
      await openRoom();
      expect(textsOf('h1')).toEqual(['Menü: Suite']);
      expect(names()).toEqual(['Home', 'Tipps', 'Info', 'WLAN', 'Abfahrten', 'Smart Home']);
      expect(order()).toContain('Die Reihenfolge ist die des Hauses.');

      await toggle('bus');
      expect(notes('bus')).toEqual(['Nur in diesem Zimmer ausgeblendet']);
      expect(await saved()).toEqual([{ menuItemKey: 'bus', enabled: false }]);
    });

    it('shows a section again at its place in the house, without an order of its own', async () => {
      await openRoom([{ menuItemKey: 'nearby', enabled: false }]);
      expect(names()).toEqual(['Home', 'Info', 'WLAN', 'Abfahrten', 'Tipps', 'Smart Home']);

      await toggle('nearby');
      expect(names()).toEqual(['Home', 'Info', 'WLAN', 'Abfahrten', 'Tipps', 'Smart Home']);
      expect(order()).toContain('die des Hauses');
      await panel.press('Speichern');
      const request = await box.request('PUT', ROOM_URL);
      expect(request.request.body).toEqual([]);
      await toggle('bus');
      await toggle('bus');
      box.answer(request, [], { ETag: '"r2"' });
      await panel.settled();
      expect(names()).toEqual(['Home', 'Tipps', 'Info', 'WLAN', 'Abfahrten', 'Smart Home']);
      expect(saveBar()).toBe('Gespeichert.');
    });

    it('keeps an order of its own when it shows a section again', async () => {
      await openRoom([
        { menuItemKey: 'info', sortIndex: 1, enabled: false },
        { menuItemKey: 'nearby', sortIndex: 2 },
      ]);
      await toggle('info');
      expect(order()).toContain('eine eigene Reihenfolge');
      const body = (await saved()) as MenuItemConfigEntryDto[];
      expect(body.filter(({ enabled }) => enabled === false)).toEqual([]);
      expect(
        body
          .filter(({ menuItemKey }) => menuItemKey !== 'lights')
          .sort((one, other) => one.sortIndex! - other.sortIndex!)
          .map(({ menuItemKey }) => menuItemKey),
      ).toEqual(['nearby', 'wifi', 'bus', 'info']);
    });

    it('keeps following the order of the house when it only renames a section', async () => {
      await openRoom();
      await panel.press('Umbenennen'); // the last one
      panel.type('name', 'Busse');
      await panel.press('Übernehmen');
      expect(notes('bus')).toEqual(['Eigener Name, im Haus „Abfahrten“']);
      expect(order()).toContain('die des Hauses');
      expect(await saved()).toEqual([{ menuItemKey: 'bus', label: { de: 'Busse' } }]);
    });

    it('has a place of its own for every section once it is sorted, and gives them back', async () => {
      await openRoom();
      await step('bus', 'ArrowUp');
      expect(order()).toContain('eine eigene Reihenfolge');

      const body = (await saved()) as MenuItemConfigEntryDto[];
      expect(body.map(({ menuItemKey, sortIndex }) => [menuItemKey, sortIndex])).toEqual([
        ['nearby', 1],
        ['info', 2],
        ['lights', 3],
        ['bus', 4],
        ['wifi', 5],
      ]);
      await panel.settled();
    });

    it('can follow the order of the house again', async () => {
      await openRoom([
        { menuItemKey: 'info', sortIndex: 1, enabled: false },
        { menuItemKey: 'nearby', sortIndex: 2 },
      ]);
      await toggle('info');
      await step('info', 'ArrowUp');
      await step('info', 'ArrowUp');
      await step('info', 'ArrowUp');
      expect(names().slice(0, 3)).toEqual(['Home', 'Info', 'Tipps']);
      await panel.press('Reihenfolge des Hauses nehmen');
      expect(names().slice(0, 3)).toEqual(['Home', 'Tipps', 'Info']);
      expect(order()).toContain('die des Hauses');
      expect(await saved()).toEqual([]);
    });

    it('cannot switch on what is off in the house, and says why', async () => {
      await openRoom([{ menuItemKey: 'lights', enabled: false }]);
      expect(isOn('lights')).toBe('false');
      expect(panel.field('lights-switch').disabled).toBe(true);
      expect(notes('lights')).toEqual([
        'Im Haus ausgeschaltet. Ein Zimmer kann nur zeigen, was auch das Haus anbietet. Menü des Hauses',
      ]);

      // what the room had hidden stays hidden should the house switch it on
      await toggle('bus');
      expect(await saved()).toEqual([
        { menuItemKey: 'lights', enabled: false },
        { menuItemKey: 'bus', enabled: false },
      ]);
    });

    it('leads to the home screen of the room where something there needs the section', async () => {
      await openRoom([], { sections: catalogue([CARD]) });
      await toggle('wifi');
      expect(isOn('wifi')).toBe('true');
      expect(notes('wifi')).toContain('Auf der Startseite: Karte „Gäste-WLAN“');
      const links = [...row('wifi').querySelectorAll('[role=alert] a')];
      expect(links.map((link) => link.getAttribute('href'))).toEqual(['/rooms/2/home']);
    });

    it('is free to hide a section whose card only the house shows', async () => {
      await openRoom([], {
        sections: catalogue([CARD]),
        overrides: [{ roomId: 2, menu: [], cards: [] }],
      });
      await toggle('wifi');
      expect(isOn('wifi')).toBe('false');
    });

    it('says when the room is gone', async () => {
      await harness.navigateByUrl('/rooms/2/menu');
      await answerCatalogues(catalogue());
      box.answer(await box.request('GET', URL), HOUSE);
      box.answer(await box.request('GET', '/api/manager/room-overrides'), []);
      box.refuse(await box.request('GET', ROOM_URL), 404, 'unknown-room');
      await panel.settled();
      expect(textsOf('app-form-alerts')[0]).toContain('Dieses Zimmer gibt es nicht mehr.');
    });
  });
});
