import { DOCUMENT, DestroyRef, effect, inject, signal, untracked } from '@angular/core';

import type { TextKey } from '../i18n/text.service';
import { problemOf } from '../session/attempt';
import { SessionService } from '../session/session.service';

/** Coming back to the page after this long reads everything again. */
const OLD_AFTER_MS = 60_000;

/**
 * What a page shows. It is read when the page opens, after a login and when somebody returns to
 * it, never in the background: every request would keep the session alive.
 */
export class Reading<T> {
  private readonly session = inject(SessionService);
  private readonly answer = signal<{ value: T; at: Date } | undefined>(undefined);
  /** With when it was read, by the clock of the box. */
  readonly current = this.answer.asReadonly();
  readonly loading = signal(false);
  readonly problem = signal<TextKey | undefined>(undefined);

  constructor(private readonly read: () => Promise<T>) {
    effect(() => {
      this.session.logins();
      untracked(() => this.load());
    });

    const document = inject(DOCUMENT);
    const returned = () => {
      const age = this.session.now().getTime() - (this.answer()?.at.getTime() ?? 0);
      if (!document.hidden && this.session.minutesLeft() === undefined && age > OLD_AFTER_MS) {
        void this.load();
      }
    };
    document.addEventListener('visibilitychange', returned);
    inject(DestroyRef).onDestroy(() => document.removeEventListener('visibilitychange', returned));
  }

  async load(): Promise<void> {
    if (this.loading()) {
      return;
    }
    this.loading.set(true);
    try {
      const value = await this.read();
      this.answer.set({ value, at: this.session.now() });
      this.problem.set(undefined);
    } catch (error) {
      this.problem.set(problemOf(error));
    } finally {
      this.loading.set(false);
    }
  }
}
