import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import { MatCalendarHarness } from '@angular/material/datepicker/testing';
import { Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { StayDto } from '@gxp/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TextService } from '../core/i18n/text.service';
import { Box, PROPERTY, provideApp } from '../testing/box';

/** 25 December, 11:30 in Berlin. */
const NOW = '2026-12-25T10:30:00Z';
const STAYS = '/api/manager/stays';
const ROOMS = [
  { id: 1, code: '1', displayName: 'Dachstudio' },
  { id: 2, code: '2', displayName: 'Scheune', defaultLanguage: 'en' as const },
];
const ANNA: StayDto = {
  id: 7,
  roomId: 1,
  displayName: 'Anna Hofmann',
  checkIn: '2026-12-24T14:00:00Z',
  checkOut: '2026-12-29T10:00:00Z',
  language: 'en',
  status: 'BOOKED',
};

describe('StayEditorComponent', () => {
  let harness: RouterTestingHarness;
  let box: Box;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
    TestBed.configureTestingModule({ providers: provideApp() });
    TestBed.inject(TextService).choose('de');
    box = new Box();
    await box.loginAs('lisa');
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => vi.useRealTimers());

  const settled = () => box.settled(harness.fixture);

  async function openNew(
    address = '/stays/new?room=1',
    property: object = PROPERTY,
  ): Promise<void> {
    await harness.navigateByUrl(address);
    await box.answerHouse(ROOMS, property);
    box.answer(await box.request('GET', STAYS), []);
    await settled();
  }

  async function open(stay: StayDto, version = '"v1"', property: object = PROPERTY): Promise<void> {
    await harness.navigateByUrl(`/stays/${stay.id}`);
    await box.answerHouse(ROOMS, property);
    box.answer(await box.request('GET', STAYS), [stay]);
    await answerStay(stay, version);
  }

  async function answerStay(stay: StayDto, version: string): Promise<void> {
    box.answer(await box.request('GET', `${STAYS}/${stay.id}`), stay, { ETag: version });
    await settled();
  }

  function field(name: string): HTMLInputElement {
    return document.getElementById(`stay-${name}`) as HTMLInputElement;
  }

  /** Letter by letter, as the fields may not touch what is being typed. */
  function type(name: string, text: string): void {
    const input = field(name);
    input.value = '';
    for (const letter of text) {
      input.value += letter;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.dispatchEvent(new Event('blur'));
  }

  async function press(text: string): Promise<void> {
    [...document.querySelectorAll('button')]
      .filter((button) => button.textContent!.trim() === text)
      .at(-1)!
      .click();
    await settled();
  }

  const question = () => document.querySelector('app-confirm h2')?.textContent?.trim();

  function problems(): Record<string, string> {
    return Object.fromEntries(
      [...document.querySelectorAll('.panel [aria-invalid=true]')].map((input) => [
        input.id.replace('stay-', ''),
        document.getElementById(input.getAttribute('aria-describedby')!)!.textContent!.trim(),
      ]),
    );
  }

  it('creates a stay from German dates in the time of the property', async () => {
    await openNew();
    expect(field('arrival').value).toBe('25.12.2026');
    expect(field('arrivalTime').value).toBe('15:00');
    expect(field('departureTime').value).toBe('11:00');

    type('guest', ' Familie Novak ');
    type('arrival', '27.03.2027');
    type('departure', '03.04.2027');
    type('departureTime', '930');
    expect(field('departure').value).toBe('03.04.2027');
    type('departureTime', '0930');
    expect(field('departureTime').value).toBe('09:30');
    await press('Anlegen');

    const request = await box.request('POST', STAYS);
    // summer time begins in between
    expect(request.request.body).toEqual({
      roomId: 1,
      displayName: 'Familie Novak',
      checkIn: '2027-03-27T14:00:00.000Z',
      checkOut: '2027-04-03T07:30:00.000Z',
      status: 'BOOKED',
    });
    box.answer(request, { ...ANNA, id: 8 });
    await settled();

    expect(TestBed.inject(Router).url).toBe('/stays');
    // the list behind reads again
    expect(box.open(STAYS)).toBe(1);
  });

  it('stays open for what is entered while it is creating the stay, and adds it to that one', async () => {
    await openNew();
    type('guest', 'Novak');
    type('departure', '27.12.2026');
    await press('Anlegen');
    const creating = await box.request('POST', STAYS);
    type('guest', 'Familie Novak');
    box.answer(creating, { ...creating.request.body, id: 8 }, { ETag: '"v1"' });
    await settled();
    expect(TestBed.inject(Router).url).toBe('/stays/new?room=1');
    expect(document.querySelector('.panel [role=alert]')?.textContent).toContain(
      'Gespeichert, bis auf das, was du währenddessen eingegeben hast.',
    );
    expect(field('guest').value).toBe('Familie Novak');

    await press('Speichern');
    const request = await box.request('PUT', `${STAYS}/8`);
    expect(request.request.headers.get('If-Match')).toBe('"v1"');
    expect(request.request.body).toMatchObject({ id: 8, displayName: 'Familie Novak' });
    box.answer(request, request.request.body, { ETag: '"v2"' });
    await settled();
    expect(TestBed.inject(Router).url).toBe('/stays');
  });

  it('closes when a time is only written out in full while it is saving', async () => {
    await openNew();
    type('guest', 'Novak ');
    type('departure', '27.12.2026');
    // saved with Enter: the field is left only afterwards
    const time = field('departureTime');
    time.value = '9';
    time.dispatchEvent(new Event('input', { bubbles: true }));
    await press('Anlegen');
    const creating = await box.request('POST', STAYS);
    time.dispatchEvent(new Event('blur'));
    expect(time.value).toBe('09:00');
    box.answer(creating, { ...creating.request.body, id: 8 }, { ETag: '"v1"' });
    await settled();
    expect(TestBed.inject(Router).url).toBe('/stays');
  });

  it('goes by the zone of the property, whatever the browser has', async () => {
    await openNew('/stays/new?room=1', { ...PROPERTY, timezone: 'Pacific/Auckland' });
    // there it is 23:30
    expect(field('arrival').value).toBe('25.12.2026');

    type('guest', 'Mia');
    type('departure', '27.12.2026');
    await press('Anlegen');

    expect((await box.request('POST', STAYS)).request.body).toMatchObject({
      checkIn: '2026-12-25T02:00:00.000Z',
      checkOut: '2026-12-26T22:00:00.000Z',
    });
  });

  it('starts with the usual times of the property and names what the room starts with', async () => {
    await openNew('/stays/new?room=2', {
      ...PROPERTY,
      defaultCheckInTime: '16:30',
      defaultCheckOutTime: '10:00',
    });

    expect(field('arrivalTime').value).toBe('16:30');
    expect(field('departureTime').value).toBe('10:00');
    const options = (name: string) =>
      [...document.querySelectorAll(`#stay-${name} option`)].map((option) =>
        option.textContent!.trim(),
      );
    expect(options('language')).toEqual(['Wie Zimmer (Englisch)', 'Deutsch', 'Englisch']);
    expect(options('appearance')).toEqual(['Wie Zimmer (Hell)', 'Hell', 'Dunkel']);
  });

  it('names every field that is missing or wrong and goes to the first', async () => {
    await openNew('/stays/new');
    type('arrival', '31.02.2027');
    type('departureTime', '25:00');
    await press('Anlegen');

    expect(problems()).toEqual({
      roomId: 'Wähle ein Zimmer.',
      guest: 'Gib einen Namen ein.',
      arrival: 'Gib ein Datum ein, zum Beispiel 27.12.2026.',
      departure: 'Gib ein Datum ein, zum Beispiel 27.12.2026.',
      departureTime: 'Gib eine Uhrzeit ein, zum Beispiel 15:00.',
    });
    expect(document.activeElement?.id).toBe('stay-roomId');

    type('arrival', '27.12.2026');
    await settled();
    expect(Object.keys(problems())).not.toContain('arrival');

    type('departure', '26.12.2026');
    type('departureTime', '11:00');
    type('guest', 'Mia');
    const rooms = document.querySelector<HTMLSelectElement>('#stay-roomId')!;
    rooms.selectedIndex = 1;
    rooms.dispatchEvent(new Event('change'));
    await press('Anlegen');
    expect(problems()).toEqual({ departure: 'Die Abreise muss nach der Anreise liegen.' });
    expect(box.open(STAYS)).toBe(0);
  });

  it('names the guest that is in the way at the field', async () => {
    await openNew();
    type('guest', 'Familie Novak');
    type('arrival', '28.12.2026');
    type('departure', '02.01.2027');
    await press('Anlegen');
    box.refuse(await box.request('POST', STAYS), 409, 'stay-overlap', {}, [
      { reference: '7', field: 'checkIn' },
      { reference: '9', field: 'checkOut' },
    ]);
    await answerStay(ANNA, '"v1"');
    await answerStay(
      { ...ANNA, id: 9, displayName: 'Marie Koch', checkIn: '2027-01-02T08:00:00Z' },
      '"v1"',
    );

    expect(problems()).toEqual({
      arrival: 'Überschneidet sich mit Anna Hofmann (bis Di, 29.12.).',
      // on the same day the time says why
      departure: 'Überschneidet sich mit Marie Koch (ab Sa, 02.01., 09:00).',
    });
    expect(field('guest').value).toBe('Familie Novak');

    // extends the stay that is open: nothing was thrown away
    type('arrival', '29.12.2026');
    type('departure', '01.01.2027');
    await press('Anlegen');
    expect((await box.request('POST', STAYS)).request.body.checkIn).toBe(
      '2026-12-29T14:00:00.000Z',
    );
  });

  it('saves without a departure, and shows it as such', async () => {
    await openNew();
    type('guest', 'Niclas & Lisa');
    field('withoutDeparture').click();
    await settled();
    expect(field('departureTime')).toBeNull();
    await press('Anlegen');

    expect((await box.request('POST', STAYS)).request.body.checkOut).toBe('9999-12-31T00:00:00Z');
  });

  it('gives an endless stay a departure', async () => {
    await open({ ...ANNA, checkOut: '9999-12-31T00:00:00Z' });
    expect(field('departure').checked).toBe(true);

    field('departure').click();
    await settled();
    expect(field('departureTime').value).toBe('11:00');
    type('departure', '27.12.2026');
    await press('Speichern');

    expect((await box.request('PUT', `${STAYS}/7`)).request.body.checkOut).toBe(
      '2026-12-27T10:00:00.000Z',
    );
  });

  it('changes only what was changed, against the version that was read', async () => {
    // ended by hand, so with seconds; and at the hour that comes twice in autumn
    await open({
      ...ANNA,
      checkIn: '2026-10-25T01:30:00Z',
      checkOut: '2026-12-23T09:12:34.567Z',
    });
    expect(field('arrivalTime').value).toBe('02:30');
    type('guest', 'Anna H.');
    await press('Speichern');

    const request = await box.request('PUT', `${STAYS}/7`);
    expect(request.request.headers.get('If-Match')).toBe('"v1"');
    expect(request.request.body).toEqual({
      ...ANNA,
      displayName: 'Anna H.',
      checkIn: '2026-10-25T01:30:00Z',
      checkOut: '2026-12-23T09:12:34.567Z',
    });
  });

  it('drops a start value that the property no longer offers, instead of failing', async () => {
    await open(ANNA, '"v1"', { ...PROPERTY, languages: [{ code: 'de' }] });
    expect(field('language').value).toBe('');

    type('guest', 'Anna H.');
    await press('Speichern');

    expect((await box.request('PUT', `${STAYS}/7`)).request.body.language).toBeUndefined();
  });

  it('overwrites nothing that somebody else saved, and loads that on request', async () => {
    await open(ANNA);
    type('guest', 'Anna H.');
    await press('Speichern');
    box.refuse(await box.request('PUT', `${STAYS}/7`), 412, 'changed-meanwhile');
    await settled();

    expect(document.querySelector('.panel [role=alert]')?.textContent).toContain(
      'Jemand anderes hat diesen Aufenthalt inzwischen geändert.',
    );
    expect(field('guest').value).toBe('Anna H.');

    await press('Neuen Stand laden');
    await box.answerHouse(ROOMS);
    await answerStay({ ...ANNA, displayName: 'Anna Schmidt' }, '"v2"');
    expect(field('guest').value).toBe('Anna Schmidt');
    expect(document.querySelector('.panel [role=alert]')?.textContent?.trim()).toBe('');

    type('guest', 'Anna S.');
    await press('Speichern');
    const again = await box.request('PUT', `${STAYS}/7`);
    expect(again.request.headers.get('If-Match')).toBe('"v2"');
  });

  it('ends a stay now, by the clock of the box', async () => {
    box.ahead = 5 * 60_000;
    await box.loginAs('lisa');
    await open(ANNA);
    type('guest', 'nicht gespeichert');
    await press('Jetzt beenden');
    expect(question()).toBe('Aufenthalt von Anna Hofmann jetzt beenden?');
    expect(document.querySelector('app-confirm')?.textContent).toContain('wird nicht gespeichert');

    await press('Jetzt beenden');
    const request = await box.request('PUT', `${STAYS}/7`);
    expect(request.request.headers.get('If-Match')).toBe('"v1"');
    expect(request.request.body).toEqual({ ...ANNA, checkOut: '2026-12-25T10:35:00.000Z' });
    box.answer(request, ANNA);
    await settled();
    expect(TestBed.inject(Router).url).toBe('/stays');
  });

  it('does not take the end back with what is entered while it is ending the stay', async () => {
    await open(ANNA);
    await press('Jetzt beenden');
    await press('Jetzt beenden');
    const ending = await box.request('PUT', `${STAYS}/7`);
    type('guest', 'Anna H.');
    box.answer(ending, ending.request.body, { ETag: '"v2"' });
    await settled();

    await press('Speichern');
    expect((await box.request('PUT', `${STAYS}/7`)).request.body).toEqual({
      ...ending.request.body,
      displayName: 'Anna H.',
    });
  });

  it('offers to end only a stay that has begun', async () => {
    await open({ ...ANNA, checkIn: '2026-12-25T14:00:00Z' });

    expect(document.querySelector('.panel__actions')?.textContent?.trim()).toBe('Löschen');
  });

  it('deletes only after a question, also what somebody else deleted before', async () => {
    await open(ANNA);
    await press('Löschen');
    expect(question()).toBe('Aufenthalt von Anna Hofmann löschen?');
    await press('Abbrechen');
    expect(box.open(`${STAYS}/7`)).toBe(0);

    await press('Löschen');
    await press('Löschen');
    box.refuse(await box.request('DELETE', `${STAYS}/7`), 404, 'unknown-stay');
    await settled();
    expect(TestBed.inject(Router).url).toBe('/stays');
  });

  it('says that a stay is gone', async () => {
    await harness.navigateByUrl('/stays/7');
    await box.answerHouse(ROOMS);
    box.answer(await box.request('GET', STAYS), []);
    box.refuse(await box.request('GET', `${STAYS}/7`), 404, 'unknown-stay');
    await settled();

    expect(document.querySelector('.panel [role=alert]')?.textContent?.trim()).toBe(
      'Diesen Aufenthalt gibt es nicht mehr.',
    );
  });

  it('asks before it throws away what is not saved', async () => {
    await openNew();
    type('guest', 'Familie Novak');
    await press('Abbrechen');
    expect(question()).toBe('Änderungen verwerfen?');
    const reload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(reload);
    expect(reload.defaultPrevented).toBe(true);

    await press('Weiter bearbeiten');
    // the key must not also answer the question that it brings up
    field('guest').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }),
    );
    await settled();
    expect(question()).toBe('Änderungen verwerfen?');
    await press('Weiter bearbeiten');
    expect(field('guest').value).toBe('Familie Novak');
    expect(TestBed.inject(Router).url).toBe('/stays/new?room=1');

    await press('Abbrechen');
    await press('Verwerfen');
    expect(TestBed.inject(Router).url).toBe('/stays');
  });

  it('lets the date be picked from a calendar that begins with Monday', async () => {
    await openNew();
    document.querySelector<HTMLButtonElement>('mat-datepicker-toggle button')!.click();
    await settled();
    const calendar = await TestbedHarnessEnvironment.documentRootLoader(harness.fixture).getHarness(
      MatCalendarHarness,
    );
    expect(document.querySelector('mat-calendar th')?.textContent).toContain('Mo');
    expect((await calendar.getCurrentViewLabel()).toLowerCase()).toContain('2026');
    expect(document.querySelector('.mat-calendar-body-today')?.textContent?.trim()).toBe('25');

    await calendar.next();
    await calendar.selectCell({ text: '3' });

    expect(field('arrival').value).toBe('03.01.2027');
  });
});
