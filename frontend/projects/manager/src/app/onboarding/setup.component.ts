import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { OnboardingStepState } from '@gxp/api-client';

import { TextKey, TextService } from '../core/i18n/text.service';
import { Reading } from '../core/page/reading';
import { PreviewButtonComponent } from '../preview/preview-button.component';
import { Onboarding } from './onboarding';
import { SetupProgressComponent } from './setup-progress.component';
import { GROUP_TEXTS, SetupGroup, SetupStep } from './steps';

type StepState = OnboardingStepState | 'open';

const STATE_TEXTS: Record<StepState, TextKey> = {
  done: 'setup.done',
  skipped: 'setup.skipped',
  open: 'setup.open',
};

/** All steps with their state, and what comes after them once none is open. */
@Component({
  selector: 'app-setup',
  imports: [PreviewButtonComponent, RouterLink, SetupProgressComponent],
  templateUrl: './setup.component.html',
  styleUrl: './setup.component.css',
})
export class SetupComponent {
  protected readonly onboarding = inject(Onboarding);
  protected readonly t = inject(TextService).t;
  protected readonly stateTexts = STATE_TEXTS;

  protected readonly reading = new Reading(() => this.onboarding.reload());
  /** Not before it is read anew: until then a step that was just left would still be open. */
  protected readonly isRead = computed(
    () => !!this.reading.current() && !!this.onboarding.progress(),
  );

  private readonly steps = computed(() =>
    this.onboarding.steps().map((step) => ({ step, state: this.stateOf(step) })),
  );
  protected readonly groups = computed(() =>
    (Object.keys(GROUP_TEXTS) as SetupGroup[]).map((group) => ({
      group,
      name: this.t(GROUP_TEXTS[group]),
      steps: this.steps().filter(({ step }) => step.group === group),
    })),
  );
  protected readonly skipped = computed(() =>
    this.steps().flatMap(({ step, state }) => (state === 'skipped' ? [step] : [])),
  );
  protected readonly hasOpen = computed(() => this.steps().some(({ state }) => state === 'open'));

  protected readonly everyday: readonly { path: string; name: TextKey; about: TextKey }[] = [
    { path: '/', name: 'nav.overview', about: 'setup.everydayOverview' },
    { path: '/stays', name: 'nav.stays', about: 'setup.everydayStays' },
    { path: '/log', name: 'nav.log', about: 'setup.everydayLog' },
  ];

  private stateOf(step: SetupStep): StepState {
    return this.onboarding.stateOf(step) ?? 'open';
  }
}
