import { Component, inject, input, model } from '@angular/core';
import type { LanguageCode } from '@gxp/api-client';

import { LANGUAGE_TEXTS } from '../house/start-choices';
import { TextService } from '../i18n/text.service';

/** Which language of the guests' texts a page shows. It says which one still lacks some. */
@Component({
  selector: 'app-language-switch',
  template: `
    @for (choice of languages; track choice.code) {
      <button
        type="button"
        class="switch__choice"
        [attr.aria-pressed]="choice.code === language()"
        (click)="language.set(choice.code)"
      >
        {{ t(choice.label) }}
        @if (incomplete().includes(choice.code)) {
          <span class="missing">{{ t('guestText.incomplete') }}</span>
        }
      </button>
    }
  `,
  styles: `
    .missing {
      margin-inline-start: 0.375rem;
      font-weight: 400;
    }
  `,
  host: { class: 'switch', role: 'group', '[attr.aria-label]': "t('guestText.language')" },
})
export class LanguageSwitchComponent {
  readonly language = model.required<LanguageCode>();
  readonly incomplete = input<readonly LanguageCode[]>([]);
  protected readonly languages = (['de', 'en'] as const).map((code) => ({
    code,
    label: LANGUAGE_TEXTS[code],
  }));
  protected readonly t = inject(TextService).t;
}
