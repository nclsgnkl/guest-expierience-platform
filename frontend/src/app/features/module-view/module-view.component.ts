import { NgComponentOutlet, NgTemplateOutlet } from '@angular/common';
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
import { IsolatedOutletDirective } from './isolated-outlet.directive';

/**
 * A module's screen or widget, or in its place the same "loading" and "not
 * available" for every module. Once ready, it stays for the lifetime of this
 * component, whatever becomes of its data: what is missing later it shows itself.
 * A widget without content says that nothing is set up yet, and one that fails
 * is "not available", without harm to the rest of Home.
 */
@Component({
  selector: 'app-module-view',
  imports: [
    IsolatedOutletDirective,
    LoadingSpinnerComponent,
    NgComponentOutlet,
    NgIcon,
    NgTemplateOutlet,
  ],
  templateUrl: './module-view.component.html',
  styleUrl: './module-view.component.css',
})
export class ModuleViewComponent {
  /** One module for the lifetime of this component. */
  readonly definition =
    input.required<Pick<ModuleDefinition, 'component' | 'live' | 'parseParams'>>();
  /** `null`: nothing is set up, only for a widget; a section then has its placeholder. */
  readonly content = input.required<object | null>();
  /** `live` and `narrow` only matter for a module with live data. */
  readonly live = input<LiveState>(LIVE_WAITING);
  readonly narrow = input<LiveNarrow>(() => undefined);
  /** Only for a module that takes them. */
  readonly params = input<object | null>(null);
  /** A low widget has no room for a symbol above its text. */
  readonly look = input<'section' | 'widget' | 'low-widget'>('section');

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

  private readonly state = computed<'ready' | 'loading' | 'unavailable' | 'empty'>(() => {
    if (this.content() === null) {
      return 'empty';
    }
    if (this.ready()) {
      return 'ready';
    }
    const { receivedAt, failed, pending } = this.live();
    return pending || (receivedAt === null && !failed) ? 'loading' : 'unavailable';
  });

  private readonly waiting = spinning(() => this.state() === 'loading');

  /** What is shown: the screen waits for a spinner that has to stay. */
  protected readonly view = computed(() =>
    this.waiting() && this.state() !== 'empty' ? 'loading' : this.state(),
  );

  protected readonly inputs = computed(() => ({
    content: this.content(),
    ...(this.definition().live && { live: this.live() }),
    ...(this.definition().live && this.look() === 'section' && { narrow: this.narrow() }),
    ...(this.definition().parseParams && { params: this.params() }),
  }));
}
