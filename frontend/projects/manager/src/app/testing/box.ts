import { HttpHeaders, provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { EnvironmentProviders, Provider, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { Configuration } from '@gxp/api-client';

import { sessionInterceptor } from '../core/session/session.interceptor';
import { SessionService } from '../core/session/session.service';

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

export const IDLE_SECONDS = 600;

/** The box in the specs, whose clock runs `ahead` of the browser's. */
export class Box {
  private readonly http = TestBed.inject(HttpTestingController);
  private logins = 0;
  ahead = 0;

  /** Waits for the request, because requests start a few microtasks after what caused them. */
  async request(method: string, url: string): Promise<TestRequest> {
    for (let i = 0; i < 50; i++) {
      const [found] = this.http.match(
        (request) => request.method === method && request.url === url,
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
  answer(request: TestRequest, body: object | null): void {
    request.flush(body, { headers: { 'GXP-Token-Expires': this.expires() } });
  }

  refuse(request: TestRequest, status: number, code = 'x', headers: HttpHeaders | {} = {}): void {
    request.flush({ code, message: '' }, { status, statusText: code, headers });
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
