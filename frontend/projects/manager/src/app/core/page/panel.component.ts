import { A11yModule } from '@angular/cdk/a11y';
import { Component, inject, input, output } from '@angular/core';
import { NgIcon } from '@ng-icons/core';

import { TextService } from '../i18n/text.service';

/**
 * An editor over its list: at the side on the PC, the whole page on the phone. It holds a form with
 * the classes `panel__form`, `panel__body` and `panel__foot` (styles.css).
 */
@Component({
  selector: 'app-panel',
  imports: [A11yModule, NgIcon],
  template: `
    <div class="backdrop" (click)="closed.emit()"></div>
    <!-- without stopPropagation the question about unsaved changes would close with the same key -->
    <section
      class="panel"
      role="dialog"
      aria-modal="true"
      aria-labelledby="panel-title"
      cdkTrapFocus
      [cdkTrapFocusAutoCapture]="true"
      (keydown.escape)="$event.stopPropagation(); closed.emit()"
    >
      <header class="head">
        <h2 id="panel-title" class="title" tabindex="-1" cdkFocusInitial>{{ name() }}</h2>
        <button
          type="button"
          class="close"
          [attr.aria-label]="t('page.close')"
          (click)="closed.emit()"
        >
          <ng-icon class="x" name="phosphorX" size="1.25rem" aria-hidden="true" />
          <ng-icon class="back" name="phosphorCaretLeft" size="1.5rem" aria-hidden="true" />
        </button>
      </header>
      <ng-content />
    </section>
  `,
  styles: `
    .backdrop {
      position: fixed;
      inset: 0;
      z-index: 2;
      background: rgb(29 27 38 / 0.45);
    }

    .panel {
      position: fixed;
      inset: 0 0 0 auto;
      z-index: 2;
      display: flex;
      flex-direction: column;
      width: 27.5rem;
      max-width: 100%;
      background: var(--color-surface);
    }

    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 1rem 0.75rem 0.5rem 1.5rem;
    }

    .title {
      min-width: 0;
      margin: 0;
      font-size: 1.25rem;
      outline: none;
      overflow-wrap: anywhere;
    }

    .close {
      display: grid;
      flex: none;
      place-items: center;
      width: var(--size-target);
      height: var(--size-target);
      padding: 0;
      border: 0;
      border-radius: 0.5rem;
      color: var(--color-text-muted);
      background: none;
      cursor: pointer;
    }

    .back {
      display: none;
    }

    @media (max-width: 47.99rem) {
      .panel {
        inset: 0;
        width: auto;
      }

      .head {
        flex-direction: row-reverse;
        justify-content: flex-end;
        gap: 0.25rem;
        padding: 0.875rem 1.25rem 0.5rem 0.5rem;
      }

      .title {
        font-size: 1.375rem;
      }

      .close {
        color: inherit;
      }

      .x {
        display: none;
      }

      .back {
        display: block;
      }
    }
  `,
})
export class PanelComponent {
  readonly name = input.required<string>();
  readonly closed = output();
  protected readonly t = inject(TextService).t;
}
