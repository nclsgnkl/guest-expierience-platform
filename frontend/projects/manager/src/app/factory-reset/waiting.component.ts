import { HttpContext, HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, afterNextRender, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FactoryResetState, ManagerFactoryResetService } from '@gxp/api-client';
import { NgIcon } from '@ng-icons/core';
import { catchError, map, of, repeat, takeWhile, timeout } from 'rxjs';

import { TextService } from '../core/i18n/text.service';
import { WITHOUT_LOGIN } from '../core/session/session.service';
import { FactoryReset } from './factory-reset';

type Answer = FactoryResetState | 'restarted' | 'silent';

const ASK_EVERY_MS = 2000;
/** A box without power doesn't refuse a request, it leaves it unanswered. */
const ANSWER_WITHIN_MS = 5000;
const LONG_MS = 3 * 60_000;
/** The box may still be checking the password of a request whose answer got lost. */
const SURE_AFTER_MS = 10_000;

/**
 * The whole page while the box restarts. It asks with the token from before: the box that still
 * knows it has not restarted yet.
 */
@Component({
  selector: 'app-factory-reset-waiting',
  imports: [NgIcon],
  template: `
    <main class="page waiting" tabindex="-1">
      <div role="status">
        <h1>{{ t(confirmed() ? 'reset.waiting' : 'reset.noAnswer') }}</h1>
        <p>{{ t(confirmed() ? 'reset.waitingText' : 'reset.noAnswerText') }}</p>
        @if (long()) {
          <p class="notice notice--warning">
            <ng-icon name="phosphorWarning" size="1.25rem" aria-hidden="true" />
            <span>{{ t(confirmed() ? 'reset.long' : 'problem.offline') }}</span>
          </p>
        }
      </div>
    </main>
  `,
  styles: `
    .waiting {
      max-width: 40rem;
      margin: 0 auto;
      padding-top: 20dvh;
      outline: none;
    }
  `,
})
export class WaitingComponent {
  private readonly reset = inject(FactoryReset);
  protected readonly t = inject(TextService).t;
  protected readonly confirmed = computed(() => this.reset.waiting()?.confirmed);
  protected readonly long = signal(false);

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    afterNextRender(() => host.querySelector('main')!.focus());

    const context = new HttpContext().set(WITHOUT_LOGIN, true);
    inject(ManagerFactoryResetService)
      .getFactoryReset('body', false, { context })
      .pipe(
        timeout(ANSWER_WITHIN_MS),
        map(({ state }): Answer => state),
        catchError((error: unknown) =>
          of<Answer>(
            error instanceof HttpErrorResponse && error.status === 401 ? 'restarted' : 'silent',
          ),
        ),
        repeat({ delay: ASK_EVERY_MS }),
        takeWhile((answer) => answer !== 'restarted', true),
        takeUntilDestroyed(),
      )
      .subscribe((answer) => this.take(answer));
  }

  private take(answer: Answer): void {
    const { since, confirmed } = this.reset.waiting()!;
    const waited = Date.now() - since;
    this.long.set(waited >= LONG_MS);
    if (answer === 'restarted') {
      this.reset.finish();
    } else if (answer === FactoryResetState.Requested) {
      this.reset.confirm();
    } else if (answer !== 'silent' && !confirmed && waited >= SURE_AFTER_MS) {
      this.reset.giveUp();
    }
  }
}
