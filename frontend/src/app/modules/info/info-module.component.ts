import {
  Component,
  type ElementRef,
  afterNextRender,
  computed,
  input,
  linkedSignal,
  untracked,
  viewChild,
} from '@angular/core';

import type { JumpParams } from '../../core/modules/jump';
import { ModuleLinkComponent } from '../../core/modules/module-link.component';
import type { InfoScreen } from './info.definition';

/**
 * The `info` module's screen (`docs/design/screens-inhouse/info.md`): the list of all topics
 * beside the chosen one, each scrolling on its own.
 */
@Component({
  selector: 'app-info-module',
  imports: [ModuleLinkComponent],
  templateUrl: './info-module.component.html',
  styleUrl: './info-module.component.css',
})
export class InfoModuleComponent {
  readonly content = input.required<InfoScreen>();
  readonly params = input<JumpParams['info'] | null>(null);

  private readonly wanted = computed(() => this.params()?.topic ?? null);
  /** By id, so that it stays when the content arrives anew, reordered or in another language. */
  protected readonly chosen = linkedSignal(
    () => this.wanted() ?? untracked(this.content).topics[0]!.id,
  );
  protected readonly selected = computed(() => {
    const { topics } = this.content();
    return topics.find((topic) => topic.id === this.chosen()) ?? topics[0]!;
  });

  private readonly index = viewChild.required<ElementRef<HTMLElement>>('index');

  constructor() {
    // on the way back, the topic may stand below what the list shows
    afterNextRender(() => {
      const list = this.index().nativeElement;
      const row = list.querySelector<HTMLElement>('[aria-current]');
      if (row) {
        list.scrollTop = row.offsetTop - (list.clientHeight - row.offsetHeight) / 2;
      }
    });
  }
}
