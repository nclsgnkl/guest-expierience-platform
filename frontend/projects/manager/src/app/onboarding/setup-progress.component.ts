import { Component, computed, inject } from '@angular/core';
import { NgIcon } from '@ng-icons/core';

import { TextService } from '../core/i18n/text.service';
import { Onboarding } from './onboarding';

/** How far a setup has got that is not over, with the ways on and out. */
@Component({
  selector: 'app-setup-progress',
  imports: [NgIcon],
  template: `
    @if (onboarding.problem(); as problem) {
      <p class="notice notice--warning" role="alert">{{ t(problem) }}</p>
    }
    <div class="notice notice--info progress">
      <ng-icon name="phosphorInfo" size="1.25rem" aria-hidden="true" />
      <span>{{ t('setup.progress', { done: done(), count: onboarding.steps().length }) }}</span>
      <div class="actions">
        <button type="button" class="button" (click)="onboarding.start()">
          {{ t('setup.goOn') }}
        </button>
        <button type="button" class="button button--plain" (click)="onboarding.finish()">
          {{ t('setup.finish') }}
        </button>
      </div>
    </div>
  `,
  styles: `
    .progress {
      margin: 0;
    }

    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
    }
  `,
})
export class SetupProgressComponent {
  protected readonly onboarding = inject(Onboarding);
  protected readonly t = inject(TextService).t;
  protected readonly done = computed(
    () => this.onboarding.steps().filter((step) => this.onboarding.stateOf(step) === 'done').length,
  );
}
