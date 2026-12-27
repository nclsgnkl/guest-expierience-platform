import { BreakpointObserver } from '@angular/cdk/layout';
import { TestRequest } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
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
  async function begin(progress: OnboardingDto, address = '/'): Promise<void> {
    await logIn(address);
    box.answer(await box.request('GET', ONBOARDING), progress);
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
    for (let step = 1; step < 6; step++) {
      await press('Weiter');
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
    expect(url()).toBe('/');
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

    await press('Weiter');
    await press('Verwerfen');
    expect(strip()).toContain('Schritt 2 von 12');
    expect((await accept(NEW)).steps).toEqual({ property: 'done' });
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
