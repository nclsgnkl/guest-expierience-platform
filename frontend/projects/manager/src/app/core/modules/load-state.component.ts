import { Component, inject, input } from '@angular/core';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { NgIcon } from '@ng-icons/core';

import { TextService } from '../i18n/text.service';
import type { LoadProgress } from './load-progress';

/** What the box has from the internet and how it gets on. What helps can stand inside of it. */
@Component({
  selector: 'app-load-state',
  imports: [MatProgressBarModule, NgIcon],
  template: `
    @let now = progress();
    <h2>{{ heading() }}</h2>
    <div role="status">
      @if (now.problem(); as text) {
        <p class="notice notice--warning">
          <ng-icon name="phosphorWarning" size="1.25rem" aria-hidden="true" />
          <span>{{ t(text) }}</span>
          <button type="button" class="button button--plain" (click)="now.follow()">
            {{ t('overview.retry') }}
          </button>
        </p>
      } @else if (now.tooLong()) {
        <p class="notice notice--info">
          <ng-icon name="phosphorInfo" size="1.25rem" aria-hidden="true" />
          <span>{{ t('module.tooLong') }}</span>
          <button type="button" class="button button--plain" (click)="now.follow()">
            {{ t('module.ask') }}
          </button>
        </p>
      } @else if (now.state()?.loading) {
        <p class="line">{{ loading() }}</p>
        <mat-progress-bar mode="indeterminate" [attr.aria-label]="loading()" />
      } @else if (error(); as text) {
        <p class="notice notice--warning">
          <ng-icon name="phosphorWarning" size="1.25rem" aria-hidden="true" />
          <span>{{ text }}</span>
        </p>
      }
      @for (line of lines(); track line) {
        <p class="line">{{ line }}</p>
      }
    </div>
    <ng-content />
  `,
  styles: `
    .line {
      margin: 0.375rem 0;
      overflow-wrap: anywhere;
    }

    .notice {
      margin-bottom: 0.5rem;
    }
  `,
})
export class LoadStateComponent {
  readonly progress = input.required<LoadProgress<{ loading: boolean }>>();
  readonly heading = input.required<string>();
  /** While the box is loading. */
  readonly loading = input.required<string>();
  /** Why it has not worked; empty when it has. */
  readonly error = input<string | undefined>();
  /** What the box has at the moment. */
  readonly lines = input<readonly string[]>([]);
  protected readonly t = inject(TextService).t;
}
