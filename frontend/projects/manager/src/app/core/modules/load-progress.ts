import { DestroyRef, inject, signal } from '@angular/core';
import { Observable, firstValueFrom, timer } from 'rxjs';

import type { TextKey } from '../i18n/text.service';
import { problemOf } from '../session/attempt';

/**
 * For the constructor of a page: how it stands with what the box loads from the internet. It
 * asks again only while the box is loading, and ends after a while, because every request extends
 * the session.
 */
export class LoadProgress<T extends { loading: boolean }> {
  /** As last heard. */
  readonly state = signal<T | undefined>(undefined);
  /** The box was still loading when the time was up. */
  readonly tooLong = signal(false);
  /** The box did not answer. */
  readonly problem = signal<TextKey | undefined>(undefined);
  private closed = false;
  private following: Promise<boolean> | undefined;
  private until = 0;
  /** What is heard next may still be from before it. */
  private askedAnew = false;

  constructor(
    private readonly read: () => Observable<T>,
    private readonly times: { readonly everyMs: number; readonly forMs: number },
  ) {
    inject(DestroyRef).onDestroy(() => (this.closed = true));
  }

  /** Whether the box has ended loading; false also when the page was left. */
  follow(): Promise<boolean> {
    this.until = Date.now() + this.times.forMs;
    this.askedAnew = true;
    this.following ??= this.ask().finally(() => (this.following = undefined));
    return this.following;
  }

  private async ask(): Promise<boolean> {
    this.tooLong.set(false);
    this.problem.set(undefined);
    while (!this.closed) {
      this.askedAnew = false;
      try {
        this.state.set(await firstValueFrom(this.read()));
      } catch (error) {
        this.problem.set(problemOf(error));
        return false;
      }
      if (this.askedAnew) {
        continue;
      }
      if (!this.state()!.loading) {
        return true;
      }
      if (Date.now() >= this.until) {
        this.tooLong.set(true);
        return false;
      }
      await firstValueFrom(timer(this.times.everyMs));
    }
    return false;
  }
}
