import { BreakpointObserver } from '@angular/cdk/layout';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestRequest } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatMenuHarness } from '@angular/material/menu/testing';
import { Router } from '@angular/router';
import type { OnboardingDto } from '@gxp/api-client';
import { BehaviorSubject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../app.component';
import { TextService } from '../core/i18n/text.service';
import { EDITORS } from '../core/modules/module-editor';
import { SessionService } from '../core/session/session.service';
import { MODULE_EDITORS } from '../modules';
import { Box, PROPERTY, provideApp, tokenOf } from '../testing/box';
import { stepsOf } from './steps';

const ONBOARDING = '/api/manager/onboarding';
const RESET = '/api/manager/factory-reset';
const NEW: OnboardingDto = { state: 'new', steps: {} };

describe('initial setup', () => {
  let fixture: ComponentFixture<App>;
  let page: HTMLElement;
  let box: Box;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideApp() });
    TestBed.inject(TextService).choose('de');
    vi.spyOn(window, 'scrollTo').mockReturnValue();
    box = new Box();
  });

  afterEach(() => vi.restoreAllMocks());

  async function logIn(address: string, username = 'lisa'): Promise<void> {
    fixture = TestBed.createComponent(App);
    page = fixture.nativeElement;
    await open(address);
    await box.loginAs(username);
    await box.settled(fixture);
  }

  /** Logged in on a box that has got this far. */
  async function begin(progress: OnboardingDto, address = '/', reset = 'none'): Promise<void> {
    await logIn(address);
    box.open(RESET); // of the overview, which Welcome replaces
    box.answer(await box.request('GET', ONBOARDING), progress);
    if (progress.state === 'new') {
      box.answer(await box.request('GET', RESET), { state: reset });
    }
    await box.settled(fixture);
  }

  async function open(address: string): Promise<void> {
    await TestBed.inject(Router).navigateByUrl(address);
    await box.settled(fixture);
  }

  async function press(text: string): Promise<void> {
    [...document.querySelectorAll<HTMLElement>('button, a')]
      .filter(
        (control) =>
          control.textContent!.trim() === text || control.getAttribute('aria-label') === text,
      )
      .at(-1)!
      .click();
    await box.settled(fixture);
  }

  /** What is saved on top of what the box has by now. */
  async function saved(has: OnboardingDto): Promise<TestRequest> {
    box.answer(await box.request('GET', ONBOARDING), has);
    return box.request('PUT', ONBOARDING);
  }

  async function accept(has: OnboardingDto): Promise<OnboardingDto> {
    const request = await saved(has);
    box.answer(request, request.request.body);
    await box.settled(fixture);
    return request.request.body;
  }

  const button = (text: string) =>
    [...page.querySelectorAll<HTMLElement>('app-setup-strip button')].find(
      (control) => control.textContent!.trim() === text,
    )!;
  const isLocked = () =>
    ['Überspringen', 'Weiter'].map((text) => button(text).getAttribute('aria-disabled') === 'true');
  const url = () => TestBed.inject(Router).url;
  const strip = () =>
    page.querySelector('app-setup-strip')?.textContent!.replace(/\s+/g, ' ').trim();

  it('welcomes on a new box instead of the overview, and after "Später" never again', async () => {
    await begin(NEW);
    expect(url()).toBe('/welcome');
    expect(document.title).toBe('Willkommen · Verwaltung');
    expect(page.querySelector('app-welcome')!.textContent).toContain(
      'WLAN, Hausinfos, Abfahrten, Wetter, Umgebung',
    );

    await press('Später');
    expect(url()).toBe('/');
    expect(await accept(NEW)).toEqual({ state: 'started', steps: {} });

    await open('/log');
    await open('/');
    expect(url()).toBe('/');
    expect(strip()).toBeUndefined();
  });

  it('does not welcome when the box is only as new as before because a reset failed', async () => {
    await begin(NEW, '/', 'failed');
    expect(url()).toBe('/');

    await open('/log');
    await open('/');
    expect(url()).toBe('/');
  });

  it('does not come back after "Später" either when the box did not save it', async () => {
    await begin(NEW);
    await press('Später');
    box.refuse(await box.request('GET', ONBOARDING), 500);
    await open('/log');
    await open('/');

    expect(url()).toBe('/');
  });

  it.each(['started', 'finished'] as const)('opens the overview when it is %s', async (state) => {
    await begin({ state, steps: {} });

    expect(url()).toBe('/');
    expect(strip()).toBeUndefined();
  });

  it('leaves another address alone, until somebody goes to the overview', async () => {
    await begin(NEW, '/log');
    expect(url()).toBe('/log');

    await open('/');
    expect(url()).toBe('/welcome');
  });

  it('leads from page to page and keeps what the box knows besides', async () => {
    await begin(NEW);
    await press('Einrichtung starten');
    await accept(NEW);
    expect(url()).toBe('/property');
    expect(strip()).toContain('Schritt 1 von 12 · Unterkunft');
    expect(strip()).toContain('Nötig für den ersten Gast');

    // meanwhile somebody went on with a phone, and a newer app knows a step more
    const elsewhere: OnboardingDto = { state: 'started', steps: { stay: 'done', later: 'done' } };
    await press('Weiter');
    expect(await accept(elsewhere)).toEqual({
      state: 'started',
      steps: { stay: 'done', later: 'done', property: 'done' },
    });
    expect(url()).toBe('/rooms');
    expect(strip()).toContain('Schritt 2 von 12 · Zimmer');

    await press('Überspringen');
    expect((await accept(elsewhere)).steps['rooms']).toBe('skipped');
    expect(url()).toBe('/greeting');
  });

  it('says where the internet is needed', async () => {
    await begin({ state: 'started', steps: {} }, '/welcome');
    await press('Einrichtung starten');
    expect(strip()).not.toContain('Braucht Internet');
    await accept({ state: 'started', steps: {} });
    for (let step = 1; step < 6; step++) {
      await press('Weiter');
      await accept({ state: 'started', steps: {} });
    }

    expect(strip()).toContain('Schritt 6 von 12 · Abfahrten');
    expect(strip()).toContain('Braucht Internet');
  });

  it('goes on with what is open, also where two steps have the same page', async () => {
    const keys = stepsOf(MODULE_EDITORS, 'de', TestBed.inject(TextService).t).map(({ key }) => key);
    const others = keys.filter((key) => key !== 'rooms' && key !== 'screen');
    const steps = Object.fromEntries(others.map((key) => [key, 'done' as const]));
    await begin({ state: 'started', steps }, '/welcome');
    await press('Einrichtung starten');
    await accept({ state: 'started', steps });
    expect(strip()).toContain('Schritt 2 von 12');

    await press('Weiter');
    const { steps: then } = await accept({ state: 'started', steps });
    expect(url()).toBe('/rooms');
    expect(strip()).toContain('Schritt 11 von 12 · Bildschirm');

    // done meanwhile with another device, and that stays
    await press('Überspringen');
    const last = await accept({ state: 'started', steps: { ...then, screen: 'done' } });
    expect(last.steps['screen']).toBe('done');
    expect(url()).toBe('/setup');
    expect(strip()).toBeUndefined();
  });

  it('stays at the step with somebody who stays with what is not saved', async () => {
    await begin({ state: 'started', steps: {} }, '/welcome');
    await press('Einrichtung starten');
    await accept({ state: 'started', steps: {} });
    box.answer(await box.request('GET', '/api/manager/property'), PROPERTY);
    box.answer(await box.request('GET', '/api/manager/property'), PROPERTY);
    await box.settled(fixture);
    const arrival = page.querySelector<HTMLInputElement>('#property-arrival')!;
    arrival.value = '16:00';
    arrival.dispatchEvent(new Event('input', { bubbles: true }));

    await press('Weiter');
    expect(document.querySelector('app-confirm h2')?.textContent).toBe('Änderungen verwerfen?');
    await press('Weiter bearbeiten');
    expect(url()).toBe('/property');
    expect(strip()).toContain('Schritt 1 von 12');
    expect(box.open(ONBOARDING)).toBe(0);
    expect(isLocked()).toEqual([false, false]);

    await press('Weiter');
    await press('Verwerfen');
    expect(strip()).toContain('Schritt 2 von 12');
    expect((await accept(NEW)).steps).toEqual({ property: 'done' });
  });

  it('goes on only after the step before is saved, and keeps the focus', async () => {
    const steps = { property: 'done', greeting: 'done' } as const;
    const others = ['wlan', 'info', 'transit', 'weather', 'surroundings'].map((key) => [
      `section-${key}`,
      'done' as const,
    ]);
    // then the same page has the next step, too
    const started: OnboardingDto = {
      state: 'started',
      steps: { ...steps, ...Object.fromEntries(others), menu: 'done', home: 'done' },
    };
    await begin(started, '/welcome');
    document.body.append(fixture.nativeElement);
    await press('Einrichtung starten');
    await accept(started);
    const next = button('Weiter');
    next.focus();

    next.click();
    next.click();
    await box.settled(fixture);
    expect(strip()).toContain('Schritt 11 von 12');
    expect(isLocked()).toEqual([true, true]);
    await press('Überspringen');
    await press('Weiter');
    expect(strip()).toContain('Schritt 11 von 12');

    expect((await accept(started)).steps).toEqual({ ...started.steps, rooms: 'done' });
    expect(box.open(ONBOARDING)).toBe(0);
    expect(isLocked()).toEqual([false, false]);
    expect(document.activeElement).toBe(next);
  });

  it('takes a double click for one, also when the box is faster than the finger', async () => {
    await begin({ state: 'started', steps: {} }, '/welcome');
    await press('Einrichtung starten');
    await accept({ state: 'started', steps: {} });
    const tap = () =>
      button('Weiter').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));

    tap();
    await box.settled(fixture);
    await accept({ state: 'started', steps: {} });
    expect(isLocked()).toEqual([false, false]);
    tap();
    await box.settled(fixture);
    expect(strip()).toContain('Schritt 2 von 12');

    await new Promise((resolve) => setTimeout(resolve, 500));
    tap();
    await box.settled(fixture);
    expect(strip()).toContain('Schritt 3 von 12');
  });

  it('waits while somebody is elsewhere, leads back and can be paused', async () => {
    await begin({ state: 'started', steps: { property: 'done' } }, '/welcome');
    await press('Einrichtung starten');
    await accept({ state: 'started', steps: { property: 'done' } });
    expect(strip()).toContain('Schritt 2 von 12');

    await open('/log');
    expect(strip()).toContain('Die Einrichtung wartet bei: Zimmer');
    expect(strip()).not.toContain('Weiter');

    await press('Zurück zum Schritt');
    expect(url()).toBe('/rooms');
    expect(strip()).toContain('Schritt 2 von 12');

    await press('Pausieren');
    expect(strip()).toBeUndefined();
    expect(box.open(ONBOARDING)).toBe(0);
  });

  it('is one line on the phone that unfolds', async () => {
    const narrow = new BehaviorSubject({ matches: true, breakpoints: {} });
    vi.spyOn(TestBed.inject(BreakpointObserver), 'observe').mockReturnValue(narrow);
    await begin(NEW);
    await press('Einrichtung starten');
    const fold = page.querySelector<HTMLElement>('app-setup-strip [aria-expanded]')!;
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(strip()).toBe('Schritt 1 von 12 · Unterkunft Weiter');

    fold.click();
    await box.settled(fixture);
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    expect(strip()).toContain('Gib deiner Unterkunft ihren Namen');
    expect(strip()).toContain('Überspringen');
  });

  it('is not there when its state cannot be read', async () => {
    await logIn('/');
    box.refuse(await box.request('GET', ONBOARDING), 500);
    await box.settled(fixture);

    expect(url()).toBe('/');
    expect(page.querySelector('app-overview')).not.toBeNull();
    expect(strip()).toBeUndefined();
  });

  it('goes away when a step cannot be saved, and the page stays', async () => {
    await begin(NEW);
    await press('Einrichtung starten');
    await accept(NEW);
    await press('Weiter');
    box.refuse(await saved({ state: 'started', steps: {} }), 500);
    await box.settled(fixture);

    expect(strip()).toBeUndefined();
    expect(url()).toBe('/rooms');
    expect(page.querySelector('app-rooms')).not.toBeNull();

    await open('/setup');
    box.answer(await box.request('GET', ONBOARDING), { state: 'started', steps: {} });
    await box.settled(fixture);
    await press('Öffnen: Zimmer');
    expect(isLocked()).toEqual([false, false]);
    await press('Weiter');
    expect(strip()).toContain('Schritt 3 von 12');
  });

  describe('its list', () => {
    const KEYS = [
      ...['property', 'rooms', 'greeting'],
      ...['wlan', 'info', 'transit', 'weather', 'surroundings'].map((key) => `section-${key}`),
      ...['menu', 'home', 'screen', 'stay'],
    ];
    /** All steps done, but for these. */
    const allBut = (others: OnboardingDto['steps'] = {}): OnboardingDto['steps'] => ({
      ...Object.fromEntries(KEYS.map((key) => [key, 'done' as const])),
      ...others,
    });
    const list = () => page.querySelector('app-setup')!;
    const text = () => list().textContent!.replace(/\s+/g, ' ').trim();
    const states = () =>
      [...list().querySelectorAll('.step__state')].map((state) => state.textContent);

    /** Opens it with what the box has, asked at the login. */
    async function show(progress: OnboardingDto): Promise<void> {
      await begin(progress, '/setup');
    }

    it('has every step in its group with its state', async () => {
      await show({ state: 'started', steps: { property: 'done', rooms: 'skipped' } });

      expect(document.title).toBe('Einrichtung · Verwaltung');
      expect([...list().querySelectorAll('h2')].map((group) => group.textContent)).toEqual([
        'Dein Haus',
        'Was Gäste finden',
        'Der Gästebildschirm',
        'Los geht’s',
      ]);
      expect(states()).toEqual(['Erledigt', 'Übersprungen', ...Array(10).fill('Offen')]);
      expect(text()).toContain('Einrichtung: 1 von 12 Schritten erledigt.');
      expect(text()).not.toContain('Im Alltag');
      const names = [...list().querySelectorAll('.step button')].map((button) =>
        button.getAttribute('aria-label'),
      );
      expect(names[3]).toBe('Öffnen: WLAN');
      expect(new Set(names).size).toBe(12);
    });

    it('comes after the last step, with what was skipped and the way there', async () => {
      const before = allBut({ 'section-weather': 'skipped' });
      delete before['stay'];
      await begin({ state: 'started', steps: before }, '/welcome');
      await press('Einrichtung starten');
      await accept({ state: 'started', steps: before });
      expect(url()).toBe('/stays');

      await press('Weiter');
      expect(url()).toBe('/setup');
      // not a word about the step that is still being saved
      expect(text()).toBe('EinrichtungWird geladen …');
      const now = await accept({ state: 'started', steps: before });
      box.answer(await box.request('GET', ONBOARDING), now);
      await box.settled(fixture);

      expect(list().querySelector('[role=status]')!.textContent).toBe(
        'Fast fertig. Das hast du übersprungen:',
      );
      expect(text()).toContain('Im Alltag');
      const skipped = list().querySelector<HTMLElement>('.skipped button')!;
      expect(skipped.textContent!.trim()).toBe('Wetter');
      skipped.click();
      await box.settled(fixture);
      expect(url()).toBe('/sections/weather');
      expect(strip()).toContain('Schritt 7 von 12 · Wetter');
    });

    it('does not call it finished while an earlier step is open', async () => {
      const steps = allBut();
      delete steps['rooms'];
      await show({ state: 'started', steps });

      expect(text()).not.toContain('Geschafft!');
      expect(states().indexOf('Offen')).toBe(1);
      await press('Fortsetzen');
      expect(url()).toBe('/rooms');
      expect(strip()).toContain('Schritt 2 von 12');
    });

    it('ends the setup, and nothing begins it anew', async () => {
      await show({ state: 'started', steps: allBut() });
      expect(text()).toContain('Geschafft!');
      await press('Einrichtung beenden');
      const later = allBut({ later: 'done' });
      expect(await accept({ state: 'started', steps: later })).toEqual({
        state: 'finished',
        steps: later,
      });
      expect(text()).toContain('Die Einrichtung ist beendet.');

      await press('Öffnen: WLAN');
      expect(url()).toBe('/sections/wlan');
      expect(strip()).toContain('Schritt 4 von 12 · WLAN');
      expect(box.open(ONBOARDING)).toBe(0);
      await press('Weiter');
      expect(await accept({ state: 'finished', steps: later })).toEqual({
        state: 'finished',
        steps: later,
      });
      expect(url()).toBe('/setup');
      box.answer(await box.request('GET', ONBOARDING), { state: 'finished', steps: later });
      await box.settled(fixture);

      await press('Zur Übersicht');
      expect(url()).toBe('/');
      expect(strip()).toBeUndefined();
    });

    it('says when ending it was not saved, and it can be tried again', async () => {
      await show({ state: 'started', steps: allBut() });
      await press('Einrichtung beenden');
      box.refuse(await saved({ state: 'started', steps: allBut() }), 500);
      await box.settled(fixture);
      expect(list().querySelector('[role=alert]')).not.toBeNull();

      await press('Einrichtung beenden');
      await accept({ state: 'started', steps: allBut() });
      expect(list().querySelector('[role=alert]')).toBeNull();
      expect(text()).toContain('Die Einrichtung ist beendet.');
    });

    it('offers to try again when it cannot be read', async () => {
      await logIn('/setup');
      box.refuse(await box.request('GET', ONBOARDING), 500);
      await box.settled(fixture);
      expect(list().querySelector('[role=alert]')).not.toBeNull();
      expect(states()).toEqual([]);

      await press('Noch einmal versuchen');
      box.answer(await box.request('GET', ONBOARDING), { state: 'finished', steps: {} });
      await box.settled(fixture);
      expect(states()).toHaveLength(12);
    });

    it('is under the account and in English too', async () => {
      TestBed.inject(TextService).choose('en');
      await begin({ state: 'finished', steps: allBut({ menu: 'skipped' }) }, '/log');
      const account = await TestbedHarnessEnvironment.loader(fixture).getHarness(MatMenuHarness);
      await account.open();
      await account.clickItem({ text: 'Setup' });
      await box.settled(fixture);
      expect(url()).toBe('/setup');
      box.answer(await box.request('GET', ONBOARDING), {
        state: 'finished',
        steps: allBut({ menu: 'skipped' }),
      });
      await box.settled(fixture);

      expect(text()).toContain('Almost done. This is what you skipped: Menu');
      expect(text()).toContain('The setup has ended.');
    });
  });

  describe('on the overview', () => {
    /** What the page itself asks for, without a screen in the only room. */
    async function answerOverview(): Promise<void> {
      const room = { id: 1, code: '1', displayName: 'Zimmer 1' };
      for (const [address, body] of [
        ['stays', []],
        ['devices', []],
        ['menu/catalogue', []],
        ['menu-config', []],
        ['property', PROPERTY],
        ['rooms', [room]],
      ] as const) {
        box.answer(await box.request('GET', `/api/manager/${address}`), body);
      }
      await box.settled(fixture);
    }
    const hints = () =>
      [...page.querySelectorAll('app-overview .notice > span')].map((hint) => hint.textContent);

    it('goes on in another browser where the box has got to', async () => {
      const steps = { property: 'done', rooms: 'skipped', greeting: 'done' } as const;
      await begin({ state: 'started', steps });
      await answerOverview();
      expect(hints()).toEqual(['Einrichtung: 2 von 12 Schritten erledigt.']);

      await press('Fortsetzen');
      expect(url()).toBe('/sections/wlan');
      expect(strip()).toContain('Schritt 4 von 12 · WLAN');
    });

    it('leads to the list when no step is open', async () => {
      const keys = stepsOf(MODULE_EDITORS, 'de', TestBed.inject(TextService).t);
      const steps = Object.fromEntries(keys.map(({ key }) => [key, 'done' as const]));
      await begin({ state: 'started', steps });
      await answerOverview();
      await press('Fortsetzen');

      expect(url()).toBe('/setup');
      expect(strip()).toBeUndefined();
    });

    it('names what is missing one by one after the end', async () => {
      await begin({ state: 'started', steps: { property: 'done' } });
      await answerOverview();
      await press('Einrichtung beenden');
      expect(await accept({ state: 'started', steps: { property: 'done' } })).toEqual({
        state: 'finished',
        steps: { property: 'done' },
      });

      expect(hints()).toEqual(['In Zimmer 1 ist noch kein Bildschirm gekoppelt.']);
    });

    it('names it one by one as well when the state cannot be read', async () => {
      await logIn('/');
      box.refuse(await box.request('GET', ONBOARDING), 500);
      await answerOverview();

      expect(hints()).toEqual(['In Zimmer 1 ist noch kein Bildschirm gekoppelt.']);
      expect(page.querySelector('app-overview [role=alert]')).toBeNull();
    });
  });

  describe('when the session ends in the middle', () => {
    beforeEach(async () => {
      await begin(NEW);
      await press('Einrichtung starten');
      await accept(NEW);
      await press('Weiter');
      box.refuse(await saved({ state: 'started', steps: {} }), 401);
      await box.settled(fixture);
    });

    it('saves the step after the login and goes on', async () => {
      const again = document.querySelector('app-login-again')!;
      expect(again.textContent).not.toContain('gespeichert');

      await box.loginAs('lisa');
      const request = await box.request('PUT', ONBOARDING);
      expect(tokenOf(request)).toBe('Bearer token-2');
      expect(request.request.body.steps).toEqual({ property: 'done' });
      box.answer(request, request.request.body);
      await box.settled(fixture);

      expect(document.querySelector('app-login-again')).toBeNull();
      expect(strip()).toContain('Schritt 2 von 12');
    });

    it('begins anew for somebody else', async () => {
      await box.loginAs('tom');
      await box.settled(fixture);
      box.answer(await box.request('GET', ONBOARDING), { state: 'started', steps: {} });
      await box.settled(fixture);

      expect(TestBed.inject(SessionService).user()).toBe('tom');
      expect(strip()).toBeUndefined();
      expect(url()).toBe('/rooms');
    });
  });
});

describe('steps of the setup', () => {
  it('have one for a new section, after the others', () => {
    const pool = {
      ...MODULE_EDITORS[0]!,
      key: 'menu',
      name: { de: 'Pool', en: 'Pool' },
      setup: { text: { de: 'Trage die Zeiten ein.', en: 'Enter the times.' } },
    };
    TestBed.configureTestingModule({
      providers: [...provideApp(), { provide: EDITORS, useValue: [...MODULE_EDITORS, pool] }],
    });
    const steps = stepsOf(TestBed.inject(EDITORS), 'de', TestBed.inject(TextService).t);

    expect(steps.map(({ name }) => name)).toEqual([
      'Unterkunft',
      'Zimmer',
      'Begrüßung & Aussehen',
      'WLAN',
      'Hausinfos',
      'Abfahrten',
      'Wetter',
      'Umgebung',
      'Pool',
      'Menü',
      'Startseite',
      'Bildschirm',
      'Aufenthalt',
    ]);
    expect(steps[8]).toMatchObject({ path: '/sections/menu', text: 'Trage die Zeiten ein.' });
    const keys = steps.map(({ key }) => key);
    expect(new Set(keys).size).toBe(keys.length);
    // what the box accepts
    expect(keys.filter((key) => !/^[a-z0-9][a-z0-9-]{0,63}$/.test(key))).toEqual([]);
  });
});
