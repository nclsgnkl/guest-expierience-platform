import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { OnboardingStepState } from '@gxp/api-client';
import { NgIcon } from '@ng-icons/core';

import { TextService } from '../core/i18n/text.service';
import { Onboarding } from './onboarding';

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

  constructor() {
    // the focus goes to the new page, past the strip
    const announcer = inject(LiveAnnouncer);
    effect(() => void announcer.announce(this.title()));
  }
}
