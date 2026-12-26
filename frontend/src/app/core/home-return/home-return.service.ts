import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';

import { GuestStateRoutingService, isStateRoute } from '../guest/guest-state-routing.service';
import { inPreview } from '../preview/preview';

/** Without a touch for this long, the kiosk goes back to Home. */
export const HOME_RETURN_MS = 3 * 60_000;

/**
 * Brings the kiosk back to Home once nobody has touched it for a while. On a
 * state screen (standby, pairing, no connection) it only makes the app start at
 * Home afterwards. `ShellComponent` starts it; it then runs for the app's lifetime. In the
 * manager's preview it leaves the screen alone.
 */
@Injectable({ providedIn: 'root' })
export class HomeReturnService {
  private readonly router = inject(Router);
  private readonly stateRouting = inject(GuestStateRoutingService);

  private readonly _timeouts = signal(0);
  /** Counts up whenever the time is over, also where the kiosk then stays. */
  readonly timeouts = this._timeouts.asReadonly();

  private readonly _resets = signal(0);
  /** Counts up when the time is over and Home is already on screen: it then starts over. */
  readonly homeResets = this._resets.asReadonly();

  private holds = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    const document = inject(DOCUMENT);
    const touched = () => this.restart();
    // capturing: no component can keep a touch from it
    document.addEventListener('pointerdown', touched, { capture: true, passive: true });
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('pointerdown', touched, { capture: true });
      clearTimeout(this.timer);
    });
    this.restart();
  }

  /** Stays where it is until the returned function is called; the time then starts anew. */
  hold(): () => void {
    this.holds += 1;
    this.restart();
    return () => {
      this.holds -= 1;
      this.restart();
    };
  }

  private restart(): void {
    clearTimeout(this.timer);
    if (this.holds === 0 && !inPreview()) {
      this.timer = setTimeout(() => this.goHome(), HOME_RETURN_MS);
    }
  }

  private goHome(): void {
    this._timeouts.update((count) => count + 1);
    this.stateRouting.forgetRoute();
    const url = this.router.url;
    if (isStateRoute(url)) {
      return;
    }
    if (url === '/') {
      this._resets.update((count) => count + 1);
    } else {
      void this.router.navigateByUrl('/');
    }
  }
}
