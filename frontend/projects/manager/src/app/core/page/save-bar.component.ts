import { Component, inject, input, output } from '@angular/core';

import { TextService } from '../i18n/text.service';

/** The lower edge of every page with a form; belongs into the form. */
@Component({
  selector: 'app-save-bar',
  template: `
    <p class="state" role="status">
      {{ changed() ? t('page.unsaved') : saved() ? t('page.saved') : '' }}
    </p>
    @if (changed()) {
      <button type="button" class="button button--plain" [disabled]="busy()" (click)="undo.emit()">
        {{ t('page.undo') }}
      </button>
    }
    <button type="submit" class="button button--primary" [disabled]="busy() || !changed()">
      {{ t('page.save') }}
    </button>
  `,
  styles: `
    :host {
      position: sticky;
      bottom: 0;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: flex-end;
      gap: 0.5rem 0.75rem;
      margin: 0 -2rem;
      padding: 0.75rem 2rem;
      border-top: 1px solid var(--color-line);
      background: var(--color-surface);
    }

    .state {
      margin: 0 auto 0 0;
      color: var(--color-text-muted);
    }

    @media (max-width: 47.99rem) {
      :host {
        /* above the bar with the pages */
        bottom: 4.5rem;
        margin: 0 -1.25rem;
        padding: 0.75rem 1.25rem;
      }
    }
  `,
})
export class SaveBarComponent {
  readonly changed = input.required<boolean>();
  readonly saved = input.required<boolean>();
  readonly busy = input.required<boolean>();
  readonly undo = output();
  protected readonly t = inject(TextService).t;
}
