import { Component, computed, input } from '@angular/core';
import { NgIcon } from '@ng-icons/core';

const ICONS = {
  recommendation: 'phosphorHeartFill',
  partner: 'phosphorHandshake',
  benefit: 'phosphorPercent',
} as const;

/** What the manager grants a place, with its name as the content. */
@Component({
  selector: 'app-surroundings-badge',
  imports: [NgIcon],
  template:
    '<ng-icon [name]="icon()" size="round(1em, 2px)" aria-hidden="true" /><span><ng-content /></span>',
  host: { '[class]': 'kind()' },
  styles: `
    :host {
      flex: none;
      display: inline-flex;
      align-items: center;
      gap: 0.3rem;
      /* Some 1.625rem, but whole pixels above and below capitals and glyph: half ones are rounded. */
      height: calc(round(1cap, 1px) + 2 * round((1.625rem - 1cap) / 2, 1px));
      padding: 0 0.6rem;
      border: 0.09375rem solid transparent;
      border-radius: 999px;
      font-size: var(--text-body);
      font-weight: 700;
      white-space: nowrap;
    }

    /* Centred by the capitals: the font's line has more room above them than below. */
    span {
      text-box: trim-both cap alphabetic;
    }

    /* Otherwise the glyph stands on the baseline of a line of text, too low. */
    ng-icon {
      display: grid;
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
export class SurroundingsBadgeComponent {
  readonly kind = input.required<keyof typeof ICONS>();
  protected readonly icon = computed(() => ICONS[this.kind()]);
}
