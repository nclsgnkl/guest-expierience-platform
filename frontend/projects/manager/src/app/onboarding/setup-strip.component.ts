import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { OnboardingStepState } from '@gxp/api-client';
import { NgIcon } from '@ng-icons/core';

import { TextService } from '../core/i18n/text.service';
import { Onboarding } from './onboarding';

/** As long as the second click of a double click may take. */
const DOUBLE_CLICK_MS = 500;

/** Above every page while the setup runs: which step it is, what to do, and on to the next. */
@Component({
  selector: 'app-setup-strip',
  imports: [NgIcon, RouterLink],
  templateUrl: './setup-strip.component.html',
  styleUrl: './setup-strip.component.css',
})
export class SetupStripComponent {
  /** On the phone it is one line, and the rest unfolds. */
  readonly narrow = input.required<boolean>();
  protected readonly onboarding = inject(Onboarding);
  protected readonly t = inject(TextService).t;
  protected readonly outcomes = OnboardingStepState;
  protected readonly unfolded = signal(false);
  protected readonly showsAll = computed(() => !this.narrow() || this.unfolded());

  protected readonly title = computed(() => {
    const steps = this.onboarding.steps();
    const step = this.onboarding.running();
    if (!step) {
      return '';
    }
    return this.onboarding.isHere()
      ? this.t('setup.position', {
          number: steps.indexOf(step) + 1,
          count: steps.length,
          step: step.name,
        })
      : this.t('setup.waiting', { step: step.name });
  });

  private leftAt = -Infinity;

  constructor() {
    // the focus goes to the new page, past the strip
    const announcer = inject(LiveAnnouncer);
    effect(() => void announcer.announce(this.title()));
  }

  /**
   * The box is often faster than the second click of a double click, which would then leave a step
   * that nobody has seen. The keyboard, which has no such clicks (`detail` is 0), need not wait.
   */
  protected leave(outcome: OnboardingStepState, { detail, timeStamp }: MouseEvent): void {
    if (detail === 0 || timeStamp - this.leftAt >= DOUBLE_CLICK_MS) {
      this.leftAt = timeStamp;
      void this.onboarding.leave(outcome);
    }
  }
}
