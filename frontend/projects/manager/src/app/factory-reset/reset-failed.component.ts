import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon } from '@ng-icons/core';

import { TextKey, TextService } from '../core/i18n/text.service';
import { Reading } from '../core/page/reading';
import { errorCode, problemOf } from '../core/session/attempt';
import { FactoryReset } from './factory-reset';

/** On the overview, until somebody dismisses it or tries again. */
@Component({
  selector: 'app-reset-failed',
  imports: [NgIcon, RouterLink],
  template: `
    @if (reading.current()?.value && !dismissed()) {
      <div class="notice notice--warning" role="alert">
        <ng-icon name="phosphorWarning" size="1.25rem" aria-hidden="true" />
        <span>
          {{ t('reset.failed') }}
          @if (problem(); as text) {
            <strong class="problem">{{ t(text) }}</strong>
          }
        </span>
        <span class="actions">
          <a class="button button--plain" routerLink="/factory-reset">{{ t('overview.retry') }}</a>
          <button
            type="button"
            class="button button--plain"
            [disabled]="busy()"
            (click)="dismiss()"
          >
            {{ t('reset.dismiss') }}
          </button>
        </span>
      </div>
    }
  `,
  styles: `
    .problem {
      display: block;
    }

    .actions {
      display: flex;
      flex: none;
      flex-wrap: wrap;
      margin: -0.25rem -0.5rem -0.25rem auto;
    }
  `,
})
export class ResetFailedComponent {
  private readonly reset = inject(FactoryReset);
  protected readonly t = inject(TextService).t;
  protected readonly reading = new Reading(() => this.reset.hasFailed());
  protected readonly dismissed = signal(false);
  protected readonly busy = signal(false);
  protected readonly problem = signal<TextKey | undefined>(undefined);

  protected async dismiss(): Promise<void> {
    this.busy.set(true);
    this.problem.set(undefined);
    try {
      await this.reset.dismiss();
      this.dismissed.set(true);
    } catch (error) {
      const inProgress =
        error instanceof HttpErrorResponse && errorCode(error) === 'factory-reset-in-progress';
      this.problem.set(inProgress ? 'reset.inProgress' : problemOf(error));
    } finally {
      this.busy.set(false);
    }
  }
}
