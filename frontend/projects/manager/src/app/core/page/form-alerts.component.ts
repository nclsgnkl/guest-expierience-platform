import { Component, inject, input, output } from '@angular/core';
import { NgIcon } from '@ng-icons/core';

import { TextKey, TextService } from '../i18n/text.service';
import type { FormState } from './form-state';

/** What went wrong with the whole form, at its top. */
@Component({
  selector: 'app-form-alerts',
  imports: [NgIcon],
  template: `
    @let form = state();
    @if (form.outdated()) {
      <p class="notice notice--warning">
        <ng-icon name="phosphorWarning" size="1.25rem" aria-hidden="true" />
        <span>{{ t(outdated()) }}</span>
      </p>
      <button type="button" class="button" [disabled]="form.busy()" (click)="reload.emit()">
        {{ t('page.loadCurrent') }}
      </button>
    }
    @if (form.problem(); as text) {
      <p class="notice notice--warning">
        <ng-icon name="phosphorWarning" size="1.25rem" aria-hidden="true" />
        <span>{{ t(text) }}</span>
      </p>
    }
  `,
  styles: `
    :host:empty {
      display: none;
    }
  `,
  host: { role: 'alert' },
})
export class FormAlertsComponent {
  readonly state =
    input.required<Pick<FormState<object, never>, 'outdated' | 'problem' | 'busy'>>();
  /** What to say when somebody else saved the same meanwhile. */
  readonly outdated = input<TextKey>('problem.unexpected');
  readonly reload = output();
  protected readonly t = inject(TextService).t;
}
