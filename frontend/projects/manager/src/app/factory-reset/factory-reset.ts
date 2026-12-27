import { HttpContext, HttpErrorResponse } from '@angular/common/http';
import { DOCUMENT, Injectable, InjectionToken, inject, signal } from '@angular/core';
import { FactoryResetState, ManagerFactoryResetService } from '@gxp/api-client';
import { firstValueFrom } from 'rxjs';

import { SAVES_NOTHING, SessionService, WITHOUT_LOGIN } from '../core/session/session.service';

/** Loads the app anew at its start page, so that nothing from before the restart stays in memory. */
export const START_ANEW = new InjectionToken<() => void>('START_ANEW', {
  providedIn: 'root',
  factory: () => {
    const document = inject(DOCUMENT);
    return () => document.location.replace(document.baseURI);
  },
});

/** Says to the app that is loaded next, in this tab, why it begins with a login. */
const RESTARTED = 'gxp.manager.restarted';

export interface Waiting {
  readonly since: number;
  /** False when the box did not answer the request, so that it may not even have arrived. */
  readonly confirmed: boolean;
}

/** The reset to factory settings: the box notes it, restarts, and carries it out while it starts. */
@Injectable({ providedIn: 'root' })
export class FactoryReset {
  private readonly box = inject(ManagerFactoryResetService);
  private readonly session = inject(SessionService);
  private readonly startAnew = inject(START_ANEW);

  private readonly wait = signal<Waiting | undefined>(undefined);
  /** While it is set there is only the page that waits for the box. */
  readonly waiting = this.wait.asReadonly();
  /** Whether the box turned out not to know of a request that it had not answered. */
  readonly notBegun = signal(false);
  /** Whether this app was loaded because the box has restarted. That says nothing about the reset. */
  readonly restarted = sessionStorage.getItem(RESTARTED) !== null;

  constructor() {
    sessionStorage.removeItem(RESTARTED);
  }

  /** Fails when the box refuses it. Never sent again after a login: that would come as a surprise. */
  async request(password: string): Promise<void> {
    const token = this.session.currentToken();
    const context = new HttpContext().set(WITHOUT_LOGIN, true);
    this.notBegun.set(false);
    let confirmed = true;
    try {
      await firstValueFrom(this.box.requestFactoryReset({ password }, 'body', false, { context }));
    } catch (error) {
      const status = error instanceof HttpErrorResponse ? error.status : undefined;
      if (status === 401 && token) {
        this.session.refused(token);
      }
      if (status !== 0) {
        throw error;
      }
      confirmed = false;
    }
    this.wait.set({ since: Date.now(), confirmed });
  }

  /** The box knows of the request after all. */
  confirm(): void {
    this.wait.update((waiting) => waiting && { ...waiting, confirmed: true });
  }

  /** Back to the page of the reset. */
  giveUp(): void {
    this.notBegun.set(true);
    this.wait.set(undefined);
  }

  /** The box does not know the token any more. */
  finish(): void {
    // without a confirmation the session may just as well have run out
    if (this.wait()?.confirmed || this.session.currentToken()) {
      sessionStorage.setItem(RESTARTED, '');
    }
    this.startAnew();
  }

  /** Whether the last one failed; false also when the box does not say. */
  async hasFailed(): Promise<boolean> {
    try {
      const { state } = await firstValueFrom(this.box.getFactoryReset());
      return state === FactoryResetState.Failed;
    } catch {
      return false;
    }
  }

  /** The failure is not to be said any more. */
  async dismiss(): Promise<void> {
    const context = new HttpContext().set(SAVES_NOTHING, true);
    await firstValueFrom(this.box.dismissFactoryReset('body', false, { context }));
  }
}
