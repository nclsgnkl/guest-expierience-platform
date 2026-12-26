import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, inject, signal } from '@angular/core';

import type { TextKey } from '../i18n/text.service';

/** The `code` of the box's error answer. */
export function errorCode(error: HttpErrorResponse): string | undefined {
  return (error.error as { code?: string } | null)?.code;
}

/** For failures that a page has no better words for. */
export function problemOf(error: unknown): TextKey {
  return error instanceof HttpErrorResponse && error.status === 0
    ? 'problem.offline'
    : 'problem.unexpected';
}

/**
 * Sends a form with a password, one at a time, and holds what went wrong. After too many wrong
 * passwords the box makes everybody at this address wait; `seconds` counts that down.
 */
export class Attempt {
  readonly busy = signal(false);
  readonly problem = signal<TextKey | undefined>(undefined);
  readonly seconds = signal(0);

  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly explain: (error: HttpErrorResponse) => TextKey | undefined) {
    inject(DestroyRef).onDestroy(() => clearInterval(this.timer));
  }

  /** As minutes and seconds. */
  waitTime(): string {
    const seconds = this.seconds();
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }

  async run(action: () => Promise<void>): Promise<boolean> {
    if (this.busy() || this.seconds() > 0) {
      return false;
    }
    this.busy.set(true);
    this.problem.set(undefined);
    try {
      await action();
      return true;
    } catch (error) {
      this.problem.set(this.reasonOf(error));
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  private reasonOf(error: unknown): TextKey {
    if (!(error instanceof HttpErrorResponse)) {
      return problemOf(error);
    }
    if (error.status === 429) {
      this.wait(Number(error.headers.get('Retry-After')) || 60);
      return 'problem.tooMany';
    }
    return this.explain(error) ?? problemOf(error);
  }

  private wait(seconds: number): void {
    const until = Date.now() + seconds * 1000;
    this.seconds.set(seconds);
    this.timer = setInterval(() => {
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      this.seconds.set(left);
      if (left === 0) {
        clearInterval(this.timer);
        this.problem.set(undefined);
      }
    }, 1000);
  }
}
