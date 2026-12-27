import { HttpContext } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import {
  ManagerOnboardingService,
  OnboardingDto,
  OnboardingState,
  OnboardingStepState,
} from '@gxp/api-client';
import { filter, firstValueFrom, map } from 'rxjs';

import { TextService } from '../core/i18n/text.service';
import { EDITORS } from '../core/modules/module-editor';
import { SAVES_NOTHING } from '../core/session/session.service';
import { SetupStep, stepsOf } from './steps';

/**
 * The initial setup: a way through the pages of this app. The box keeps how far it has got; only
 * the step that is under way right now is known here. Whatever fails, the app works without it.
 */
@Injectable({ providedIn: 'root' })
export class Onboarding {
  private readonly box = inject(ManagerOnboardingService);
  private readonly router = inject(Router);
  private readonly editors = inject(EDITORS);
  private readonly texts = inject(TextService);

  readonly steps = computed(() => stepsOf(this.editors, this.texts.language(), this.texts.t));

  private readonly stored = signal<OnboardingDto | undefined>(undefined);
  /** As the box had it last; undefined as long as it could not be read. */
  readonly progress = this.stored.asReadonly();

  private readonly runningKey = signal<string | undefined>(undefined);
  /** The step that the strip shows; without one there is no strip. */
  readonly running = computed(() => this.steps().find(({ key }) => key === this.runningKey()));

  private readonly path = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => this.currentPath()),
    ),
    { initialValue: this.currentPath() },
  );
  /** Whether the page of the running step is open, or one that belongs to it. */
  readonly isHere = computed(() => {
    const step = this.running();
    return !!step && (this.path() === step.path || this.path().startsWith(`${step.path}/`));
  });

  private readonly welcomed = signal(false);
  private saving: Promise<void> = Promise.resolve();

  constructor() {
    effect(() => {
      if (
        this.stored()?.state === OnboardingState.New &&
        !this.welcomed() &&
        this.path() === '/' &&
        !this.router.currentNavigation()
      ) {
        this.welcomed.set(true);
        untracked(() => this.router.navigateByUrl('/welcome', { replaceUrl: true }));
      }
    });
  }

  /** For everybody who logs in: nothing is left of the one before. */
  open(): void {
    this.runningKey.set(undefined);
    this.stored.set(undefined);
    this.welcomed.set(false);
    firstValueFrom(this.box.getOnboarding()).then(
      (progress) => this.stored.set(progress),
      () => undefined,
    );
  }

  /** Begins, or goes on with the first step that is open. */
  async start(): Promise<void> {
    if (await this.run(this.steps().find((step) => this.isOpen(step)) ?? this.steps()[0]!)) {
      this.welcomed.set(true);
      await this.save({});
    }
  }

  /** Opens the page of a step, with the strip. */
  async run(step: SetupStep): Promise<boolean> {
    const isThere = await this.go(step.path);
    if (isThere) {
      this.runningKey.set(step.key);
    }
    return isThere;
  }

  /** On to the next open step; nothing happens when somebody stays with what is not saved. */
  async leave(outcome: OnboardingStepState): Promise<void> {
    const step = this.running();
    if (!step) {
      return;
    }
    const steps = this.steps();
    const next = steps.slice(steps.indexOf(step) + 1).find((other) => this.isOpen(other));
    if (next ? await this.run(next) : await this.go('/')) {
      if (!next) {
        this.pause();
      }
      await this.save({ [step.key]: outcome });
    }
  }

  /** Without the strip from now on; the step stays open. */
  pause(): void {
    this.runningKey.set(undefined);
  }

  /** From "Willkommen" to the overview, for good. */
  async later(): Promise<void> {
    this.welcomed.set(true);
    if (await this.go('/')) {
      await this.save({});
    }
  }

  private isOpen({ key }: SetupStep): boolean {
    return !this.stored()?.steps[key];
  }

  private currentPath(): string {
    return this.router.url.split(/[?#]/)[0]!;
  }

  /** Two steps can have the same page, and the router does not go where it already is. */
  private async go(path: string): Promise<boolean> {
    return this.router.url === path || (await this.router.navigateByUrl(path)) === true;
  }

  /**
   * One after the other, and each on top of what the box has by now: somebody may have gone on
   * with another device. What is done stays done.
   */
  private save(outcome: OnboardingDto['steps']): Promise<void> {
    this.saving = this.saving.then(async () => {
      try {
        const { state, steps } = await firstValueFrom(this.box.getOnboarding());
        const done = Object.entries(steps).filter(([, was]) => was === OnboardingStepState.Done);
        const progress = {
          state: state === OnboardingState.New ? OnboardingState.Started : state,
          steps: { ...steps, ...outcome, ...Object.fromEntries(done) },
        };
        // nothing of what somebody entered, so the login must not promise to save that
        const context = new HttpContext().set(SAVES_NOTHING, true);
        this.stored.set(
          await firstValueFrom(this.box.updateOnboarding(progress, 'body', false, { context })),
        );
      } catch {
        this.pause();
      }
    });
    return this.saving;
  }
}
