import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GuestStateRoutingService } from '../guest/guest-state-routing.service';
import { HOME_RETURN_MS, HomeReturnService } from './home-return.service';

/** The way through the real routes, standby and pairing is in `app.routes.spec.ts`. */
describe('HomeReturnService', () => {
  const navigateByUrl = vi.fn((_url: string) => Promise.resolve(true));
  const forgetRoute = vi.fn();
  let router: { url: string };
  let service: HomeReturnService;

  beforeEach(() => {
    vi.useFakeTimers();
    navigateByUrl.mockClear();
    forgetRoute.mockClear();
    router = { url: '/info' };
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: Router, useValue: Object.assign(router, { navigateByUrl }) },
        { provide: GuestStateRoutingService, useValue: { forgetRoute } },
      ],
    });
    service = TestBed.inject(HomeReturnService);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  const pass = (ms: number) => vi.advanceTimersByTime(ms);

  it('goes Home after 3 minutes, counted from the last touch', () => {
    pass(HOME_RETURN_MS - 1);
    const button = document.body.appendChild(document.createElement('button'));
    button.addEventListener('pointerdown', (event) => event.stopPropagation());
    button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    button.remove();

    pass(HOME_RETURN_MS - 1);
    expect(navigateByUrl).not.toHaveBeenCalled();
    pass(1);
    expect(navigateByUrl).toHaveBeenCalledExactlyOnceWith('/');
    expect(service.homeResets()).toBe(0);
  });

  it('tells a Home that is already on screen, once per absence', () => {
    router.url = '/';

    pass(3 * HOME_RETURN_MS);
    expect(service.homeResets()).toBe(1);
    expect(navigateByUrl).not.toHaveBeenCalled();

    document.dispatchEvent(new Event('pointerdown'));
    pass(HOME_RETURN_MS);
    expect(service.homeResets()).toBe(2);
  });

  it('waits while held, touched or not, and starts anew afterwards', () => {
    pass(HOME_RETURN_MS - 1);
    const release = service.hold();
    document.dispatchEvent(new Event('pointerdown'));
    pass(10 * HOME_RETURN_MS);
    expect(navigateByUrl).not.toHaveBeenCalled();

    release();
    pass(HOME_RETURN_MS - 1);
    expect(navigateByUrl).not.toHaveBeenCalled();
    pass(1);
    expect(navigateByUrl).toHaveBeenCalledOnce();
  });

  it.each(['/standby', '/pairing', '/connection'])(
    'leaves %s alone, but forgets the section',
    (url) => {
      router.url = url;

      pass(HOME_RETURN_MS);

      expect(forgetRoute).toHaveBeenCalledOnce();
      expect(navigateByUrl).not.toHaveBeenCalled();
      expect(service.homeResets()).toBe(0);
    },
  );
});
