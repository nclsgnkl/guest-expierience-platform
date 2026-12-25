import { Component, computed, input } from '@angular/core';
import { NgIcon } from '@ng-icons/core';

const ICONS = {
  recommendation: 'phosphorHeartFill',
  partner: 'phosphorHandshake',
  benefit: 'phosphorPercent',
} as const;

/** What the manager grants a place, with its name as the content. */
@Component({
  selector: 'app-umgebung-badge',
  imports: [NgIcon],
  template: '<ng-icon [name]="icon()" size="1em" aria-hidden="true" /><ng-content />',
  host: { '[class]': 'kind()' },
  styles: `
    :host {
      flex: none;
      display: inline-flex;
      align-items: center;
      gap: 0.3rem;
      height: 1.625rem;
      padding: 0 0.6rem;
      border: 0.09375rem solid transparent;
      border-radius: 999px;
      font-size: var(--text-body);
      font-weight: 700;
      white-space: nowrap;
    }

    :host(.recommendation) {
      background: var(--color-recommendation-background);
      color: var(--color-recommendation-text);
    }

    :host(.partner) {
      border-color: currentColor;
    }

    :host(.benefit) {
      border-color: currentColor;
      border-radius: 0.4rem;
      background: var(--color-benefit-background);
      color: var(--color-benefit-text);
    }
  `,
})
export class UmgebungBadgeComponent {
  readonly kind = input.required<keyof typeof ICONS>();
  protected readonly icon = computed(() => ICONS[this.kind()]);
}
