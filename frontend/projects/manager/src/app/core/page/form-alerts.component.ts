import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  effect,
  inject,
  input,
  output,
} from '@angular/core';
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
    @if (enteredSince(); as text) {
      @if (form.enteredSince()) {
        <p class="notice notice--info">
          <ng-icon name="phosphorInfo" size="1.25rem" aria-hidden="true" />
          <span>{{ t(text) }}</span>
        </p>
      }
    }
    @if (form.problem(); as text) {
      <p class="notice notice--warning">
        <ng-icon name="phosphorWarning" size="1.25rem" aria-hidden="true" />
        <span>{{ t(text) }}</span>
      </p>
    }
  `,
  styles: `
    :host {
      outline: none;
    }

    :host:empty {
      display: none;
    }
  `,
  host: { role: 'alert', tabindex: '-1' },
})
export class FormAlertsComponent {
  readonly state =
    input.required<
      Pick<FormState<object, never>, 'outdated' | 'problem' | 'busy' | 'enteredSince'>
    >();
  /** What to say when somebody else saved the same meanwhile. */
  readonly outdated = input<TextKey>('problem.unexpected');
  /**
   * What to say when something was entered while the rest was being saved: for a panel, which stays
   * open then. A page says it at its lower edge.
   */
  readonly enteredSince = input<TextKey>();
  readonly reload = output();
  protected readonly t = inject(TextService).t;

  constructor() {
    const injector = inject(Injector);
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    // whoever saves at the lower edge of a long page would see nothing of it
    effect(() => {
      if (this.state().outdated() || this.state().problem()) {
        afterNextRender(() => host.focus(), { injector });
      }
    });
  }
}
