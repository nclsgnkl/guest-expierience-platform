import { Component, computed, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import { NgIcon } from '@ng-icons/core';

import { PropertyContentService } from '../content/property-content.service';
import { ModuleDataStore } from '../guest/module-data.store';
import { jumpWith, type JumpParams } from './jump';

/**
 * Leads from one section to another, which then offers the way back. Only for a
 * module's screen, not for its widgets. Nothing is shown while the room does not
 * have the target; one without content opens its placeholder.
 */
@Component({
  selector: 'app-module-link',
  imports: [NgIcon],
  template: `
    @if (target(); as target) {
      <button type="button" class="module-link" (click)="open(target.route)">
        {{ label() }}
        <ng-icon name="phosphorArrowRight" size="1.25rem" aria-hidden="true" />
      </button>
    }
  `,
  styles: `
    :host {
      display: contents;
    }

    .module-link {
      min-height: max(var(--size-touch-min), 44px);
      display: inline-flex;
      align-items: center;
      gap: var(--space-3);
      padding: 0 var(--space-4) 0 var(--space-5);
      border: var(--border-glass);
      border-radius: 999px;
      background: var(--color-surface-glass);
      color: var(--color-text-primary);
      font: inherit;
      font-size: 1rem;
      font-weight: 700;
      text-align: left;
      overflow-wrap: anywhere;
      cursor: pointer;
    }
  `,
})
export class ModuleLinkComponent<K extends keyof JumpParams> {
  /** The key of the section it leads to. */
  readonly to = input.required<K>();
  /** What to choose there; the target opens as usual when it cannot use it. */
  readonly params = input<JumpParams[K] | null>(null);
  readonly label = input.required<string>();

  private readonly content = inject(PropertyContentService);
  private readonly router = inject(Router);
  private readonly epoch = inject(ModuleDataStore).epoch;

  protected readonly target = computed(() =>
    this.content.property().menuItems.find((item) => item.id === this.to()),
  );

  protected open(route: string): void {
    const jump = { params: this.params(), back: true, epoch: this.epoch() };
    void this.router.navigateByUrl(route, jumpWith(jump));
  }
}
