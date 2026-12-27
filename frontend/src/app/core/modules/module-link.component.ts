import { Location } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import { NgIcon } from '@ng-icons/core';

import { PropertyContentService } from '../content/property-content.service';
import { ModuleDataStore } from '../guest/module-data.store';
import { jumpIn, jumpWith, type JumpParams } from './jump';

/**
 * Leads from one section to another, which then offers the way back. Only for a
 * module's screen, not for its widgets. Nothing is shown while the room does not
 * have the target. One without content opens its placeholder, but not to show
 * something particular: then there is no link either.
 *
 * Leading to where the guest has just come from, it takes the place of this section
 * in the history and offers no way back: to and fro makes no chain.
 */
@Component({
  selector: 'app-module-link',
  imports: [NgIcon],
  template: `
    @if (target(); as target) {
      <button
        type="button"
        class="module-link"
        [class.module-link--named]="label() === null"
        (click)="open(target.route)"
      >
        @if (label() === null) {
          <ng-icon [name]="target.icon" size="1.25rem" aria-hidden="true" />
        }
        {{ label() ?? target.label }}
        <ng-icon name="phosphorArrowRight" size="1.25rem" aria-hidden="true" />
      </button>
    }
  `,
  styles: `
    :host {
      display: contents;
    }

    .module-link {
      position: relative;
      min-height: var(--size-touch-min);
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

    .module-link--named {
      padding-left: var(--space-5);
      font-size: var(--text-body);
    }

    /* The touch target, where the pill is lower. */
    .module-link::after {
      content: '';
      position: absolute;
      inset: min(0px, (100% - 44px) / 2) 0;
    }
  `,
})
export class ModuleLinkComponent<K extends keyof JumpParams> {
  /** The key of the section it leads to. */
  readonly to = input.required<K>();
  /** What to choose there; the target opens as usual when it cannot use it. */
  readonly params = input<JumpParams[K] | null>(null);
  /** Without one: the target's name and symbol, as the menu has them. */
  readonly label = input<string | null>(null);
  /** What this section has to be opened with to show again, on the way back, what it shows now. */
  readonly here = input<JumpParams[keyof JumpParams] | null>(null);

  private readonly content = inject(PropertyContentService);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly epoch = inject(ModuleDataStore).epoch;

  protected readonly target = computed(() => {
    const target = this.content.property().menuItems.find((item) => item.id === this.to());
    return target && (target.module || this.params() === null) ? target : null;
  });

  protected open(route: string): void {
    const epoch = this.epoch();
    const params = this.params();
    const state = this.location.getState() as object | null;
    const made = jumpIn(state);
    const from = made?.epoch === epoch ? made.from : null;
    if (from === route) {
      const jump = { params, from: null, epoch };
      void this.router.navigateByUrl(route, { ...jumpWith(jump), replaceUrl: true });
      return;
    }
    if (this.here() !== null) {
      // the router's own entries in the state stay, or it could not come back here
      const kept = { ...state, ...jumpWith({ params: this.here(), from, epoch }).state };
      this.location.replaceState(this.location.path(true), '', kept);
    }
    void this.router.navigateByUrl(route, jumpWith({ params, from: this.router.url, epoch }));
  }
}
