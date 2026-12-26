import { BreakpointObserver } from '@angular/cdk/layout';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogHarness } from '@angular/material/dialog/testing';
import { MatMenuHarness } from '@angular/material/menu/testing';
import { Router } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from './app.component';
import { Box, PROPERTY, provideApp, tokenOf } from './testing/box';

describe('App', () => {
  let fixture: ComponentFixture<App>;
  let page: HTMLElement;
  let box: Box;

  beforeEach(() => {
    localStorage.setItem('gxp.manager.language', 'de');
    TestBed.configureTestingModule({
      providers: provideApp(),
    });
    fixture = TestBed.createComponent(App);
    page = fixture.nativeElement;
    box = new Box();
  });

  afterEach(() => vi.useRealTimers());

  async function open(address: string): Promise<void> {
    await TestBed.inject(Router).navigateByUrl(address);
    await fixture.whenStable();
  }

  async function answerPage(name: string): Promise<void> {
    box.answer(await box.request('GET', '/api/manager/property'), { ...PROPERTY, name });
    box.answer(await box.request('GET', '/api/manager/rooms'), []);
    box.answer(await box.request('GET', '/api/manager/stays'), []);
    box.answer(await box.request('GET', '/api/manager/devices'), []);
    await fixture.whenStable();
  }

  /** Fills in the form that is in front, by the names of its fields. */
  function submit(values: Record<string, string>): void {
    const form = [...document.querySelectorAll('form')].at(-1)!;
    for (const [name, value] of Object.entries(values)) {
      const field = form.elements.namedItem(name) as HTMLInputElement;
      field.value = value;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    form.requestSubmit();
  }

  async function logIn(username = 'lisa'): Promise<void> {
    submit({ username, password: 'secret' });
    await box.acceptLogin(username);
    await fixture.whenStable();
  }

  async function menu(item: string): Promise<void> {
    const account = await TestbedHarnessEnvironment.loader(fixture).getHarness(MatMenuHarness);
    await account.open();
    await account.clickItem({ text: item });
    await fixture.whenStable();
  }

  async function dialogs(): Promise<string[]> {
    const open =
      await TestbedHarnessEnvironment.documentRootLoader(fixture).getAllHarnesses(MatDialogHarness);
    return Promise.all(open.map(async (dialog) => (await dialog.getTitleText()).trim()));
  }

  it('asks for a login before it shows anything, and then opens the page of the address', async () => {
    await open('/');
    expect(page.querySelector('app-shell')).toBeNull();
    expect(box.open('/api/manager/property')).toBe(0);

    await logIn();
    await answerPage('Haus am See');

    expect(page.querySelector('nav [aria-current="page"]')?.textContent?.trim()).toBe('Übersicht');
    expect(page.querySelector('.bar__house')?.textContent).toContain('Haus am See');
    expect(page.querySelector('.entry--account')?.textContent).toContain('lisa · Deutsch');
  });

  it('has three pages in the bar of the phone and the others under "Mehr"', async () => {
    const narrow = new BehaviorSubject({ matches: true, breakpoints: {} });
    vi.spyOn(TestBed.inject(BreakpointObserver), 'observe').mockReturnValue(narrow);
    await open('/property');
    await logIn();
    await box.settled(fixture);
    const bar = () =>
      [...page.querySelectorAll('nav .entry')].map((entry) => entry.textContent!.trim());

    expect(bar()).toEqual(['Übersicht', 'Aufenthalte', 'Zimmer']);
    expect(page.querySelector('.entry--current')?.textContent).toContain('Mehr');
    const more = await TestbedHarnessEnvironment.loader(fixture).getHarness(MatMenuHarness);
    await more.open();
    const items = await more.getItems();
    const texts = await Promise.all(items.slice(0, 10).map((item) => item.getText()));
    const others = [
      'Startseite',
      'Menü',
      'Begrüßung & Aussehen',
      'WLAN',
      'Hausinfos',
      'Abfahrten',
      'Wetter',
      'Umgebung',
      'Unterkunft',
      'Protokoll',
    ];
    expect(texts).toEqual(others);

    narrow.next({ matches: false, breakpoints: {} });
    await box.settled(fixture);
    expect(bar()).toEqual(['Übersicht', 'Aufenthalte', 'Zimmer & Bildschirme', ...others]);
    expect(page.querySelector('nav')!.textContent).toContain('Bereiche');
  });

  it('opens the start page at an address it does not know', async () => {
    await open('/gone');

    expect(TestBed.inject(Router).url).toBe('/');
  });

  it('shows how to install the certificate without a login', async () => {
    await open('/certificate');

    expect(page.querySelector('a[download]')?.getAttribute('href')).toBe('/api/pairing/ca');
    expect(document.title).toBe('Browserwarnung abstellen · Verwaltung');
  });

  it.each([
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) Safari/604.1', 5, 'iPhone und iPad'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', 5, 'iPhone und iPad'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', 0, 'Mac'],
  ])('opens the certificate steps of the device in hand (%s, %i)', async (agent, touch, name) => {
    vi.stubGlobal('navigator', { userAgent: agent, maxTouchPoints: touch, language: 'de' });
    try {
      await open('/certificate');
    } finally {
      vi.unstubAllGlobals();
    }

    const opened = [...page.querySelectorAll('details[open] summary')];
    expect(opened.map((summary) => summary.textContent)).toEqual([name]);
  });

  it('switches all texts, the title and the language of the document', async () => {
    await open('/');
    await logIn();

    await menu('English');

    expect(page.querySelector('h1')?.textContent).toBe('Overview');
    expect(document.title).toBe('Overview · Administration');
    expect(document.documentElement.lang).toBe('en');
  });

  it('tells which page is open, and begins there after a change of page', async () => {
    await open('/');
    expect(document.title).toBe('Anmelden · Verwaltung');
    await logIn();
    expect(document.title).toBe('Übersicht · Verwaltung');
    const entry = [...page.querySelectorAll<HTMLElement>('nav .entry')].find(
      (link) => link.textContent!.trim() === 'Zimmer & Bildschirme',
    )!;

    const scroll = vi.spyOn(window, 'scrollTo').mockReturnValue();
    entry.focus();
    entry.click();
    await box.settled(fixture);

    expect(document.title).toBe('Zimmer & Bildschirme · Verwaltung');
    expect(document.activeElement).toBe(page.querySelector('main'));
    expect(scroll).toHaveBeenCalledWith(0, 0);

    // a panel only lies over the page, and has its own way with the focus
    const add = page.querySelector<HTMLElement>('a[href$="/rooms/new"]')!;
    add.focus();
    await open('/rooms/new');
    expect(document.activeElement).not.toBe(page.querySelector('main'));
    expect(document.title).toBe('Zimmer & Bildschirme · Verwaltung');
  });

  it('says that a login was wrong and forgets the password', async () => {
    await open('/');
    submit({ username: 'lisa', password: 'wrong' });
    box.refuse(await box.request('POST', '/api/manager/login'), 401, 'invalid-credentials');
    await fixture.whenStable();

    expect(page.querySelector('[role=alert]')?.textContent?.trim()).toBe(
      'Benutzer oder Passwort stimmt nicht.',
    );
    expect(page.querySelector<HTMLInputElement>('[name=password]')?.value).toBe('');
    expect(page.querySelector<HTMLInputElement>('[name=username]')?.value).toBe('lisa');
  });

  it('counts down while the box refuses further attempts', async () => {
    await open('/');
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    submit({ username: 'lisa', password: 'wrong' });
    box.refuse(await box.request('POST', '/api/manager/login'), 429, 'too-many-attempts', {
      'Retry-After': '75',
    });
    await fixture.whenStable();

    const button = page.querySelector<HTMLButtonElement>('button[type=submit]')!;
    expect(page.querySelector('[role=alert]')?.textContent).toContain('Zu viele Fehlversuche.');
    expect(button.disabled).toBe(true);
    expect(button.textContent?.trim()).toBe('Wieder möglich in 1:15');
    submit({ password: 'secret' });
    expect(box.open('/api/manager/login')).toBe(0);

    vi.advanceTimersByTime(75_000);
    await fixture.whenStable();
    expect(button.disabled).toBe(false);
    expect(button.textContent?.trim()).toBe('Anmelden');
  });

  describe('when the session has ended', () => {
    const passwords = { current: 'secret', next: 'new-secret', repeat: 'new-secret' };

    beforeEach(async () => {
      await open('/');
      await logIn();
      await answerPage('Haus');
      await menu('Passwort ändern');
      submit(passwords);
      box.refuse(await box.request('PUT', '/api/manager/password'), 401);
      await fixture.whenStable();
    });

    it('asks for a login over the page, keeps the form and then sends it', async () => {
      expect(await dialogs()).toEqual(['Passwort ändern', 'Kurz wieder anmelden']);
      const again = document.querySelector('app-login-again')!;
      expect(again.querySelector<HTMLInputElement>('[name=username]')?.value).toBe('lisa');
      expect(again.querySelector('button')?.textContent?.trim()).toBe('Anmelden und speichern');
      expect(document.querySelector<HTMLInputElement>('[name=repeat]')?.value).toBe('new-secret');

      await logIn();

      const change = await box.request('PUT', '/api/manager/password');
      expect(change.request.body).toEqual({
        currentPassword: 'secret',
        newPassword: 'new-secret',
      });
      expect(tokenOf(change)).toBe('Bearer token-2');
      change.flush(null);
      await box.acceptLogin('lisa');
      await fixture.whenStable();
      expect(document.querySelector('app-change-password')?.textContent).toContain(
        'Dein Passwort ist geändert.',
      );
    });

    it('throws everything away when somebody else logs in', async () => {
      const shell = page.querySelector('app-shell');

      await logIn('tom');
      await fixture.whenStable();

      expect(await dialogs()).toEqual([]);
      expect(page.querySelector('app-shell')).not.toBe(shell);
      expect(page.querySelector('.entry--account')?.textContent).toContain('tom');
      expect(box.open('/api/manager/password')).toBe(0);
      await answerPage('Haus');
    });
  });

  it('asks before a logout throws away what is not saved', async () => {
    await open('/property');
    await logIn();
    await box.answerHouse([]);
    box.answer(await box.request('GET', '/api/manager/property'), PROPERTY);
    await box.settled(fixture);
    const arrival = page.querySelector<HTMLInputElement>('#property-arrival')!;
    arrival.value = '16:00';
    arrival.dispatchEvent(new Event('input', { bubbles: true }));

    await menu('lisa abmelden');
    expect(await dialogs()).toEqual(['Änderungen verwerfen?']);
    expect(box.open('/api/manager/logout')).toBe(0);
    [...document.querySelectorAll<HTMLElement>('app-confirm button')].at(-1)!.click();

    box.answer(await box.request('POST', '/api/manager/logout'), null);
    await box.settled(fixture);
    expect(page.querySelector('app-login-page')).not.toBeNull();
  });

  it('names the field when a new password cannot be used', async () => {
    await open('/');
    await logIn();
    await menu('Passwort ändern');
    const problem = () => {
      const field = document.querySelector('[aria-invalid=true]')!;
      const note = document.getElementById(field.getAttribute('aria-describedby')!)!;
      return [field.getAttribute('name'), note.textContent?.trim()];
    };

    submit({ current: 'secret', next: 'short', repeat: 'short' });
    await fixture.whenStable();
    expect(problem()).toEqual(['next', 'Das neue Passwort braucht mindestens 8 Zeichen.']);

    submit({ next: 'long-enough', repeat: 'long-enouhg' });
    await fixture.whenStable();
    expect(problem()).toEqual(['repeat', 'Die beiden neuen Passwörter sind verschieden.']);
    expect(box.open('/api/manager/password')).toBe(0);

    submit({ repeat: 'long-enough' });
    const change = await box.request('PUT', '/api/manager/password');
    box.refuse(change, 400, 'current-password-mismatch');
    await fixture.whenStable();
    expect(problem()).toEqual(['current', 'Das bisherige Passwort stimmt nicht.']);
  });
});
