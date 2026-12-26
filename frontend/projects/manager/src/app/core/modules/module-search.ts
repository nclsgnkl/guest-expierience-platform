import { DestroyRef, inject, signal } from '@angular/core';

import { TextService } from '../i18n/text.service';
import { problemOf } from '../session/attempt';

/** Why there are no hits, in the words of the module. */
export class SearchProblem extends Error {}

/** As the box has it for every module. */
const MIN_LENGTH = 2;

/** For the constructor of a page: a search on the box, shown with `app-module-search`. */
export class ModuleSearch<Hit> {
  private readonly t = inject(TextService).t;
  readonly busy = signal(false);
  /** Undefined until somebody has searched. */
  readonly hits = signal<readonly Hit[] | undefined>(undefined);
  readonly problem = signal<string | undefined>(undefined);
  private closed = false;

  /**
   * @param find throws a `SearchProblem` when it has something to say
   * @param mayBeEmpty whether something else than the text already says what to look for
   */
  constructor(
    private readonly find: (query: string) => Promise<readonly Hit[]>,
    private readonly mayBeEmpty: () => boolean = () => false,
  ) {
    inject(DestroyRef).onDestroy(() => (this.closed = true));
  }

  async run(text: string): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.hits.set(undefined);
    this.problem.set(undefined);
    const query = text.trim();
    if (query.length < MIN_LENGTH && (query || !this.mayBeEmpty())) {
      this.problem.set(this.t('module.searchShort'));
      return;
    }
    this.busy.set(true);
    try {
      const hits = await this.find(query);
      this.hits.set(hits);
    } catch (error) {
      if (!this.closed) {
        this.problem.set(error instanceof SearchProblem ? error.message : this.t(problemOf(error)));
      }
    } finally {
      this.busy.set(false);
    }
  }
}
