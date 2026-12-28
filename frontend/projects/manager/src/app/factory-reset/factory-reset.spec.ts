import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestRequest } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatMenuHarness } from '@angular/material/menu/testing';
import { Router } from '@angular/router';
import { StayStatus } from '@gxp/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../app.component';
import { TextService } from '../core/i18n/text.service';
import { Box, provideApp, tokenOf } from '../testing/box';
import { START_ANEW } from './factory-reset';

const RESET = '/api/manager/factory-reset';
const STAYS = '/api/manager/stays';
const PASSWORD = 'my-own-secret';
const MINUTE = 60_000;
const ROOMS = [
  { id: 1, code: 'z1', displayName: 'Zimmer 1' },
  { id: 2, code: 'z2', displayName: 'Zimmer 2' },
];

describe('reset to factory settings', () => {
  let fixture: ComponentFixture<App>;
  let page: HTMLElement;
  let box: Box;
  let startAnew: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(() => {
    sessionStorage.clear();
    startAnew = vi.fn<() => void>();
    configure();
    vi.spyOn(window, 'scrollTo').mockReturnValue();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  function configure(): void {
    TestBed.configureTestingModule({
      providers: [...provideApp(), { provide: START_ANEW, useValue: startAnew }],
    });
    TestBed.inject(TextService).choose('de');
    box = new Box();
  }

  async function logIn(address: string): Promise<void> {
    fixture = TestBed.createComponent(App);
    page = fixture.nativeElement;
    await open(address);
    await box.loginAs('lisa');
    await box.settled(fixture);
  }

  async function open(address: string): Promise<void> {
    await TestBed.inject(Router).navigateByUrl(address);
    await box.settled(fixture);
  }

  /** The page of the reset, with whoever has a stay. */
  async function openReset(stays: object[] = []): Promise<void> {
    await logIn('/factory-reset');
    box.answer(await box.request('GET', STAYS), stays);
    await box.answerHouse(ROOMS);
    await box.settled(fixture);
  }

  const field = () => page.querySelector<HTMLInputElement>('[name=password]')!;
  const check = () => page.querySelector<HTMLInputElement>('[name=understood]')!;
  const button = () => page.querySelector<HTMLButtonElement>('button[type=submit]')!;
  const said = () => page.textContent!.replace(/\s+/g, ' ');

  async function enter(password: string): Promise<void> {
    field().value = password;
    field().dispatchEvent(new Event('input', { bubbles: true }));
    await fixture.whenStable();
  }

  async function submit(): Promise<TestRequest> {
    if (!check().checked) {
      check().click();
    }
    await enter(PASSWORD);
    button().click();
    return box.request('POST', RESET);
  }

  async function refused(...answer: [number, string?, Record<string, string>?]): Promise<void> {
    box.refuse(await submit(), ...answer);
    await box.settled(fixture);
  }

  /** From here on the clock stands still between the questions of the waiting page. */
  async function waitingAfter(answer: (request: TestRequest) => void): Promise<void> {
    const request = await submit();
    await fixture.whenStable();
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
    answer(request);
    await vi.advanceTimersByTimeAsync(20);
    expect(page.querySelector('app-factory-reset-waiting')).not.toBeNull();
  }

  const accept = (request: TestRequest) =>
    request.flush({ state: 'requested' }, { status: 202, statusText: 'Accepted' });
  const loseAnswer = (request: TestRequest) => request.error(new ProgressEvent('error'));

  /** The next question of the waiting page. */
  async function asked(answer: (request: TestRequest) => void, later = 2000): Promise<void> {
    answer(await box.request('GET', RESET));
    await vi.advanceTimersByTimeAsync(later);
  }
  const knows = (state: string) => (request: TestRequest) => box.answer(request, { state });
  const refuseToken = (request: TestRequest) => box.refuse(request, 401);

  it('is in the menu of the account, right before the logout', async () => {
    await logIn('/log');
    const account = await TestbedHarnessEnvironment.loader(fixture).getHarness(MatMenuHarness);
    await account.open();
    const items = await Promise.all((await account.getItems()).map((item) => item.getText()));
    expect(items.slice(-2)).toEqual(['Auf Werkseinstellungen zurücksetzen', 'lisa abmelden']);

    await account.clickItem({ text: 'Auf Werkseinstellungen zurücksetzen' });
    await box.settled(fixture);
    expect(document.title).toBe('Auf Werkseinstellungen zurücksetzen · Verwaltung');
    expect(said()).toContain('Dein Konto „lisa“ mit seinem Passwort');
  });

  it.each([
    ['de', 'Gastnamen und das WLAN-Passwort: Lösche sie von Hand, bevor du die Box weitergibst.'],
    ['en', 'guest names and the Wi-Fi password: delete them by hand before you hand the box on.'],
  ] as const)('says that the backups stay on the box (%s)', async (language, text) => {
    await openReset();
    TestBed.inject(TextService).choose(language);
    await fixture.whenStable();

    const kept = page.querySelectorAll('.lists section')[1];
    expect(kept.textContent).toContain(text);
  });

  it('needs the tick and the password', async () => {
    await openReset();
    expect(button().disabled).toBe(true);
    await enter(PASSWORD);
    expect(button().disabled).toBe(true);
    check().click();
    await fixture.whenStable();
    expect(button().disabled).toBe(false);
    await enter('');
    expect(button().disabled).toBe(true);

    page.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await box.settled(fixture);
    expect(box.open(RESET)).toBe(0);
  });

  describe('with stays', () => {
    const at = (hours: number) => new Date(Date.now() + hours * 60 * MINUTE).toISOString();
    const stay = (displayName: string, roomId: number, from: number, until: number, more = {}) => ({
      id: roomId,
      roomId,
      displayName,
      checkIn: at(from),
      checkOut: at(until),
      status: StayStatus.Booked,
      ...more,
    });

    it('warns with name and room of a guest who is here', async () => {
      await openReset([stay('Familie Klein', 2, -5, 5), stay('Herr Morgen', 1, 5, 9)]);

      expect(page.querySelector('.notice')?.textContent?.trim()).toBe(
        'Gerade da: Familie Klein (Zimmer 2). Ihr Bildschirm zeigt danach nur noch einen Kopplungscode.',
      );
    });

    it('names all of several guests', async () => {
      await openReset([stay('Familie Klein', 2, -5, 5), stay('Frau Groß', 1, -5, 5)]);

      expect(said()).toContain('Gerade da: Familie Klein (Zimmer 2), Frau Groß (Zimmer 1). Ihre');
    });

    it('does not warn of guests who are gone, not yet here or have cancelled', async () => {
      await openReset([
        stay('Gestern', 1, -9, -5),
        stay('Morgen', 1, 5, 9),
        stay('Abgesagt', 2, -5, 5, { status: StayStatus.Cancelled }),
      ]);

      expect(page.querySelector('.notice')).toBeNull();
    });

    it('says so when it cannot tell whether somebody is here', async () => {
      await logIn('/factory-reset');
      box.refuse(await box.request('GET', STAYS), 500);
      await box.answerHouse(ROOMS);
      await box.settled(fixture);

      expect(page.querySelector('.notice')?.textContent).toContain('ließ sich nicht prüfen');
    });
  });

  it('says at the field that the password is wrong, and forgets it', async () => {
    await openReset();
    await refused(400, 'current-password-mismatch');

    expect(page.querySelector('#reset-password-note')?.textContent?.trim()).toBe(
      'Das Passwort stimmt nicht.',
    );
    expect(field().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(field());
    expect(field().value).toBe('');
    expect(button().disabled).toBe(true);
    expect(check().checked).toBe(true);
  });

  it('counts down after too many wrong passwords', async () => {
    await openReset();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    await refused(429, 'too-many-attempts', { 'Retry-After': '75' });
    await enter(PASSWORD);

    expect(page.querySelector('#reset-password-note')?.textContent).toContain(
      'Wieder möglich in 1:15',
    );
    expect(button().disabled).toBe(true);

    vi.advanceTimersByTime(75_000);
    await fixture.whenStable();
    expect(said()).not.toContain('Wieder möglich');
    expect(button().disabled).toBe(false);
  });

  it.each([
    [403, 'factory-reset-on-site-only', 'Zurücksetzen geht nur im WLAN der Unterkunft'],
    [409, 'factory-reset-in-progress', 'Die Box wird gerade schon zurückgesetzt'],
    [500, 'internal', 'Das Zurücksetzen hat nicht begonnen. Es ist nichts gelöscht.'],
  ])('explains a %i', async (status, code, text) => {
    await openReset();
    await refused(status, code);

    expect(page.querySelector('p[role=alert]')?.textContent).toContain(text);
    expect(field().value).toBe('');
  });

  it('does not reset by itself after a login in between', async () => {
    await openReset();
    await refused(401);
    expect(document.querySelector('app-login-again')).not.toBeNull();

    await box.loginAs('lisa');
    await box.settled(fixture);

    expect(box.open(RESET)).toBe(0);
    expect(said()).toContain('Gib dein Passwort noch einmal ein.');
  });

  it('waits without navigation until the box has restarted, then begins anew', async () => {
    await openReset();
    const token = 'Bearer token-1';
    await waitingAfter((request) => {
      expect(request.request.body).toEqual({ password: PASSWORD });
      expect(tokenOf(request)).toBe(token);
      accept(request);
    });
    expect(page.querySelector('app-shell')).toBeNull();
    expect(said()).toContain('Die Box wird zurückgesetzt und startet neu.');

    await asked(knows('requested'));
    await asked(loseAnswer);
    await asked((request) => box.refuse(request, 503));
    expect(startAnew).not.toHaveBeenCalled();
    await asked((request) => {
      expect(tokenOf(request)).toBe(token);
      refuseToken(request);
    });

    expect(startAnew).toHaveBeenCalledOnce();
    expect(document.querySelector('app-login-again')).toBeNull();
    expect(box.open(RESET)).toBe(0);
    expect(JSON.stringify({ ...sessionStorage, ...localStorage })).not.toContain(PASSWORD);
  });

  it('shows no login over the waiting page when another answer says that the session is over', async () => {
    await openReset();
    await waitingAfter(accept);
    await vi.advanceTimersByTimeAsync(11 * MINUTE);

    expect(document.querySelector('app-login-again')).toBeNull();
    expect(page.querySelector('app-factory-reset-waiting')).not.toBeNull();
  });

  it('says after three minutes what helps, also when the box leaves questions unanswered', async () => {
    await openReset();
    await waitingAfter(accept);
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(said()).not.toContain('Trenne die Box kurz vom Strom');

    await vi.advanceTimersByTimeAsync(MINUTE + 10_000);
    expect(said()).toContain('Trenne die Box kurz vom Strom; sie macht dann von selbst weiter.');
    expect(box.open(RESET)).toBeGreaterThan(20);
  });

  it('looks for itself when the answer to the request got lost', async () => {
    await openReset();
    await waitingAfter(loseAnswer);
    expect(said()).toContain('Vielleicht wird sie schon zurückgesetzt.');
    expect(said()).not.toContain('Die Box wird zurückgesetzt und startet neu.');

    await asked(knows('requested'));
    expect(said()).toContain('Die Box wird zurückgesetzt und startet neu.');
    await asked(refuseToken);
    expect(startAnew).toHaveBeenCalledOnce();
  });

  it.each(['none', 'failed'])(
    'goes back only when the box surely knows nothing of the request (%s)',
    async (state) => {
      await openReset();
      await waitingAfter(loseAnswer);
      for (let i = 0; i < 5; i++) {
        await asked(knows(state));
      }
      expect(page.querySelector('app-factory-reset-waiting')).not.toBeNull();

      await asked(knows(state));
      expect(page.querySelector('app-factory-reset-waiting')).toBeNull();
      expect(page.querySelector('app-factory-reset p[role=alert]')?.textContent).toBe(
        'Das Zurücksetzen hat nicht begonnen. Es ist nichts gelöscht. Versuche es noch einmal.',
      );
      expect(document.activeElement).toBe(field());
      expect(startAnew).not.toHaveBeenCalled();
    },
  );

  describe('after the restart', () => {
    const NOTE = 'Die Box ist neu gestartet. Melde dich mit deinem bisherigen Passwort an.';

    async function loginPage(): Promise<void> {
      fixture = TestBed.createComponent(App);
      page = fixture.nativeElement;
      await open('/');
    }

    it('says on the login page once that the box has restarted, and not more', async () => {
      await openReset();
      await waitingAfter(accept);
      await asked(refuseToken);
      vi.useRealTimers();
      fixture.destroy();

      TestBed.resetTestingModule();
      configure();
      await loginPage();
      expect(said()).toContain(NOTE);

      TestBed.resetTestingModule();
      configure();
      await loginPage();
      expect(said()).not.toContain(NOTE);
    });
  });

  describe('that failed', () => {
    async function overview(state: string): Promise<void> {
      await logIn('/');
      box.answer(await box.request('GET', RESET), { state });
      await box.settled(fixture);
    }
    const notice = () => page.querySelector('app-reset-failed .notice');
    const press = async (text: string) => {
      [...notice()!.querySelectorAll<HTMLElement>('a, button')]
        .find((control) => control.textContent!.trim() === text)!
        .click();
      await box.settled(fixture);
    };

    it('is said on the overview until somebody dismisses it', async () => {
      await overview('failed');
      expect(notice()?.textContent).toContain(
        'Das Zurücksetzen hat nicht geklappt. Es ist nichts gelöscht.',
      );

      await press('Ausblenden');
      box.refuse(await box.request('DELETE', RESET), 500);
      await box.settled(fixture);
      expect(notice()?.textContent).toContain('Das hat nicht geklappt.');

      await press('Ausblenden');
      box.answer(await box.request('DELETE', RESET), null);
      await box.settled(fixture);
      expect(notice()).toBeNull();
    });

    it('leads back to the page of the reset', async () => {
      await overview('failed');
      await press('Noch einmal versuchen');

      expect(TestBed.inject(Router).url).toBe('/factory-reset');
    });

    it.each(['none', 'requested'])('says nothing for %s', async (state) => {
      await overview(state);

      expect(notice()).toBeNull();
    });
  });
});
