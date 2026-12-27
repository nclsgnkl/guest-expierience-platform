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

import { TextKey, TextService } from '../core/i18n/text.service';
import { EDITORS } from '../core/modules/module-editor';
import { problemOf } from '../core/session/attempt';
import { SAVES_NOTHING } from '../core/session/session.service';
import { FactoryReset } from '../factory-reset/factory-reset';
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
  private readonly reset = inject(FactoryReset);

  readonly steps = computed(() => stepsOf(this.editors, this.texts.language(), this.texts.t));

  private readonly stored = signal<OnboardingDto | undefined>(undefined);
  /** As the box had it last; undefined as long as it could not be read. */
  readonly progress = this.stored.asReadonly();
  /** Whether nobody has ended it yet; false as long as that is not known. */
  readonly isUnderWay = computed(() => {
    const state = this.stored()?.state;
    return state !== undefined && state !== OnboardingState.Finished;
  });
  /** Why it could not be read or saved the last time. */
  readonly problem = signal<TextKey | undefined>(undefined);

  private readonly runningKey = signal<string | undefined>(undefined);
  /** The step that the strip shows; without one there is no strip. */
  readonly running = computed(() => this.steps().find(({ key }) => key === this.runningKey()));

  private readonly leaving = signal(false);
  /** Whether a step is being left: the next one can only be left after that. */
  readonly isLeaving = this.leaving.asReadonly();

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
  /** Reads and saves, one after the other. */
  private queue: Promise<void> = Promise.resolve();
  private reading: Promise<void> | undefined;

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
    this.problem.set(undefined);
    void this.reload();
  }

  /**
   * Reads it again: somebody may have gone on with another device. Never fails, and waits for what
   * is still being saved, like the step that somebody has just left.
   */
  reload(): Promise<void> {
    return (this.reading ??= this.enqueue(async () => {
      try {
        const progress = await firstValueFrom(this.box.getOnboarding());
        // the overview says that a reset has failed; "Willkommen" would look like it had worked
        if (
          progress.state === OnboardingState.New &&
          !this.welcomed() &&
          (await this.reset.hasFailed())
        ) {
          this.welcomed.set(true);
        }
        this.stored.set(progress);
        this.problem.set(undefined);
      } catch (error) {
        this.stored.set(undefined);
        this.failed(error);
      }
      this.reading = undefined;
    }));
  }

  /** Begins, or goes on with the first step that is open. */
  async start(): Promise<void> {
    const next = this.steps().find((step) => this.isOpen(step));
    if (next ? await this.run(next) : await this.go('/setup')) {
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

  /** On to the next open step, after the last to the list; nothing happens when somebody stays with what is not saved. */
  async leave(outcome: OnboardingStepState): Promise<void> {
    const step = this.running();
    if (!step || this.leaving()) {
      return;
    }
    this.leaving.set(true);
    try {
      const steps = this.steps();
      const next = steps.slice(steps.indexOf(step) + 1).find((other) => this.isOpen(other));
      if (next ? await this.run(next) : await this.go('/setup')) {
        if (!next) {
          this.pause();
        }
        await this.save({ [step.key]: outcome });
      }
    } finally {
      this.leaving.set(false);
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

  /** For good: opening a step again later does not begin it anew. */
  async finish(): Promise<void> {
    await this.save({}, true);
  }

  /** Undefined for a step that is open. */
  stateOf({ key }: SetupStep): OnboardingStepState | undefined {
    return this.stored()?.steps[key];
  }

  private isOpen(step: SetupStep): boolean {
    return !this.stateOf(step);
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
  private save(outcome: OnboardingDto['steps'], isOver = false): Promise<void> {
    return this.enqueue(async () => {
      try {
        const { state, steps } = await firstValueFrom(this.box.getOnboarding());
        const done = Object.entries(steps).filter(([, was]) => was === OnboardingStepState.Done);
        const progress = {
          state: isOver
            ? OnboardingState.Finished
            : state === OnboardingState.New
              ? OnboardingState.Started
              : state,
          steps: { ...steps, ...outcome, ...Object.fromEntries(done) },
        };
        // nothing of what somebody entered, so the login must not promise to save that
        const context = new HttpContext().set(SAVES_NOTHING, true);
        this.stored.set(
          await firstValueFrom(this.box.updateOnboarding(progress, 'body', false, { context })),
        );
        this.problem.set(undefined);
        if (isOver) {
          this.pause();
        }
      } catch (error) {
        this.failed(error);
      }
    });
  }

  private failed(error: unknown): void {
    this.pause();
    this.problem.set(problemOf(error));
  }

  /** Nothing that is put in here may fail. */
  private enqueue(task: () => Promise<void>): Promise<void> {
    return (this.queue = this.queue.then(task));
  }
}
