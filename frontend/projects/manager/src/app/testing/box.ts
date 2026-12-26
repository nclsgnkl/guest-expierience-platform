import { HttpHeaders, provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { EnvironmentProviders, Provider, provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { ApiErrorDetail, Configuration, RoomDto } from '@gxp/api-client';
import { provideIcons } from '@ng-icons/core';

import { ICONS } from '../app.icons';
import { routes } from '../app.routes';
import { EDITORS } from '../core/modules/module-editor';
import { sessionInterceptor } from '../core/session/session.interceptor';
import { SessionService } from '../core/session/session.service';
import { MODULE_EDITORS } from '../modules';

/** For specs: the app's own way to the box, answered by hand. */
export function provideBox(): (Provider | EnvironmentProviders)[] {
  return [
    provideZonelessChangeDetection(),
    provideHttpClient(withInterceptors([sessionInterceptor])),
    provideHttpClientTesting(),
    { provide: Configuration, useValue: new Configuration({ basePath: '' }) },
    { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
  ];
}

/** With all pages, to open them at their address. */
export function provideApp(): (Provider | EnvironmentProviders)[] {
  return [
    ...provideBox(),
    provideRouter(routes, withComponentInputBinding()),
    provideIcons(ICONS),
    { provide: EDITORS, useValue: MODULE_EDITORS },
  ];
}

/** As the box answers it, and what a page may send back only in full. */
export const PROPERTY = {
  name: 'Haus am See',
  timezone: 'Europe/Berlin',
  mainLanguage: 'de',
  languages: [
    { code: 'de', shortLabel: 'DE', label: 'Deutsch', locale: 'de-DE' },
    { code: 'en', shortLabel: 'EN', label: 'English', locale: 'en-GB' },
  ],
  defaultAppearance: 'light',
  appearances: [
    { mode: 'light', icon: 'phosphorSun' },
    { mode: 'dark', icon: 'phosphorMoon' },
  ],
  defaultCheckInTime: '15:00',
  defaultCheckOutTime: '11:00',
  brandPrimary: '#5b6472',
  brandPrimaryDeep: '#3f4652',
  brandSecondary: '#8892a0',
  logoAssetId: 11,
  artworkAssetId: 12,
  heroSubtitle: { de: 'Schön, dass ihr da seid', en: 'Great to have you here' },
  headline: { de: 'Willkommen, {stay.displayName}!', en: 'Welcome, {stay.displayName}!' },
  paragraph: { de: 'Fühlt euch wie zuhause.', en: 'Make yourself at home.' },
  standbyHeadline: { de: '{property.name}', en: '{property.name}' },
  standbyMessage: { de: 'Herzlich willkommen', en: 'Welcome' },
};

export const IDLE_SECONDS = 600;

/** The box in the specs, whose clock runs `ahead` of the browser's. */
export class Box {
  private readonly http = TestBed.inject(HttpTestingController);
  private logins = 0;
  ahead = 0;

  /** Waits for the request, because requests start a few microtasks after what caused them. */
  async request(method: string, url: string): Promise<TestRequest> {
    for (let i = 0; i < 50; i++) {
      let taken = false; // only the first: another one waits for its own answer
      const [found] = this.http.match(
        (request) => !taken && (taken = request.method === method && request.url === url),
      );
      if (found) {
        return found;
      }
      await Promise.resolve();
    }
    throw new Error(`no ${method} ${url}`);
  }

  open(url: string): number {
    return this.http.match((request) => request.url === url).length;
  }

  /** An answer as the box gives it to a valid token. */
  answer(request: TestRequest, body: object | null, headers: Record<string, string> = {}): void {
    request.flush(body, { headers: { 'GXP-Token-Expires': this.expires(), ...headers } });
  }

  /** What nearly every page asks for. */
  async answerHouse(rooms: RoomDto[], property: object = PROPERTY): Promise<void> {
    this.answer(await this.request('GET', '/api/manager/property'), property);
    this.answer(await this.request('GET', '/api/manager/rooms'), rooms);
  }

  /**
   * What follows an answer runs in promises that Angular does not wait for. Then it is over when
   * nothing is under way any more, or when a navigation waits for the answer to a question.
   */
  async settled(fixture: ComponentFixture<unknown>): Promise<void> {
    const pause = () => new Promise((resolve) => setTimeout(resolve));
    await pause();
    let over = false;
    const stable = fixture.whenStable().finally(() => (over = true));
    while (!over && !document.querySelector('app-confirm h2')?.textContent) {
      await Promise.race([stable, pause()]);
    }
  }

  refuse(
    request: TestRequest,
    status: number,
    code = 'x',
    headers: HttpHeaders | {} = {},
    details: Partial<ApiErrorDetail>[] = [],
  ): void {
    request.flush({ code, message: '', details }, { status, statusText: code, headers });
  }

  /** Accepts the login request that is under way; the token is `token-1`, `token-2`, ... */
  async acceptLogin(username: string): Promise<TestRequest> {
    const request = await this.request('POST', '/api/manager/login');
    request.flush({
      token: `token-${++this.logins}`,
      username,
      idleTimeoutSeconds: IDLE_SECONDS,
      expiresAt: this.expires(),
    });
    return request;
  }

  async loginAs(username: string): Promise<void> {
    const done = TestBed.inject(SessionService).login(username, 'secret');
    await this.acceptLogin(username);
    await done;
  }

  private expires(): string {
    return new Date(Date.now() + this.ahead + IDLE_SECONDS * 1000).toISOString();
  }
}

export function tokenOf(request: TestRequest): string | null {
  return request.request.headers.get('Authorization');
}
