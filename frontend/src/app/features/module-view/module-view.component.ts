import { NgComponentOutlet } from '@angular/common';
import { Component, computed, inject, input, linkedSignal } from '@angular/core';
import { NgIcon } from '@ng-icons/core';

import { TranslationService } from '../../core/i18n/translation.service';
import { LoadingSpinnerComponent, spinning } from '../../core/modules/loading-spinner.component';
import {
  LIVE_WAITING,
  type LiveNarrow,
  type LiveState,
  type ModuleDefinition,
} from '../../core/modules/module-api';

/**
 * A module's screen, or in its place the same "loading" and "not available" for
 * every module. Once ready, the screen stays for the lifetime of this component,
 * whatever becomes of its data: what is missing later it shows itself.
 */
@Component({
  selector: 'app-module-view',
  imports: [LoadingSpinnerComponent, NgComponentOutlet, NgIcon],
  templateUrl: './module-view.component.html',
  styleUrl: './module-view.component.css',
})
export class ModuleViewComponent {
  /** One module for the lifetime of this component. */
  readonly definition = input.required<Pick<ModuleDefinition, 'component' | 'live'>>();
  readonly content = input.required<object>();
  /** `live` and `narrow` only matter for a module with live data. */
  readonly live = input<LiveState>(LIVE_WAITING);
  readonly narrow = input<LiveNarrow>(() => undefined);

  protected readonly t = inject(TranslationService).t;

  private readonly ready = linkedSignal<boolean, boolean>({
    source: () => {
      const source = this.definition().live;
      const data = this.live().data;
      if (!source) {
        return true;
      }
      return data !== null && (source.ready?.(data) ?? !source.pending?.(data));
    },
    computation: (now, previous) => now || (previous?.value ?? false),
  });

  private readonly state = computed<'ready' | 'loading' | 'unavailable'>(() => {
    if (this.ready()) {
      return 'ready';
    }
    const { receivedAt, failed, pending } = this.live();
    return pending || (receivedAt === null && !failed) ? 'loading' : 'unavailable';
  });

  private readonly waiting = spinning(() => this.state() === 'loading');

  /** What is shown: the screen waits for a spinner that has to stay. */
  protected readonly view = computed(() => (this.waiting() ? 'loading' : this.state()));

  protected readonly inputs = computed(() => ({
    content: this.content(),
    ...(this.definition().live && { live: this.live(), narrow: this.narrow() }),
  }));
}
