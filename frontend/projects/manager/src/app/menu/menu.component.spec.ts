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
    await box.answerHouse([{ id: 2, code: '2', displayName: 'Suite' }]);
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

  it('begins "Mehr" after the fourth section that is on, and moves the line along', async () => {
    await open([{ menuItemKey: 'lights', enabled: false }]);
    expect(names()).toEqual(['Home', 'Info', 'Umgebung', 'Smart Home', 'WLAN', 'Abfahrten']);
    expect(document.querySelector('.line')).toBeNull();

    await toggle('lights');
    expect(underLine()).toBe('Smart Home');
    document
      .getElementById('menu-bus-handle')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    await panel.settled();
    document
      .getElementById('menu-bus-handle')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    await panel.settled();
    expect(names()).toEqual(['Home', 'Info', 'Umgebung', 'Abfahrten', 'Smart Home', 'WLAN']);
    expect(underLine()).toBe('Abfahrten');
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
    expect(names().at(-1)).toBe('Busse');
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

  it('names what leads to a section, and leads there instead of switching it off', async () => {
    await open([], catalogue([CARD, CARD_IN_ROOM]));
    expect(notes('wifi')).toContain(
      'Auf der Startseite: Karte „Gäste-WLAN“ und Karte „Gäste-WLAN“ im Zimmer Suite',
    );

    await toggle('wifi');
    expect(isOn('wifi')).toBe('true');
    expect(row('wifi').querySelector('[role=alert]')!.textContent).toContain('erst abschalten');
    expect([...row('wifi').querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual(
      ['/home', '/rooms/2'],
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
});
