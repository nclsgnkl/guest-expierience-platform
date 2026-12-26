import { NgTemplateOutlet } from '@angular/common';
import { Component, TemplateRef, contentChild, inject, input } from '@angular/core';

import { TextService } from '../i18n/text.service';
import type { ModuleSearch } from './module-search';

/**
 * A search field with what the box finds. An `ng-template` inside of it draws a hit, which it
 * gets; its texts and its button stand side by side. Another field to search by, with the class
 * `field`, can stand inside as well.
 */
@Component({
  selector: 'app-module-search',
  imports: [NgTemplateOutlet],
  template: `
    @let now = search();
    <div class="ask">
      <div class="field text">
        <label class="field__label" [for]="name()">{{ label() }}</label>
        <!-- Enter would save the page -->
        <input
          #query
          class="field__input"
          type="search"
          enterkeyhint="search"
          autocomplete="off"
          maxlength="100"
          [id]="name()"
          [attr.aria-describedby]="name() + '-note'"
          [attr.aria-invalid]="!!now.problem()"
          (keydown.enter)="$event.preventDefault(); now.run(query.value)"
        />
      </div>
      <ng-content select=".field" />
      <button type="button" class="button" [disabled]="now.busy()" (click)="now.run(query.value)">
        {{ t('module.search') }}
      </button>
    </div>
    <span class="field__note" [id]="name() + '-note'">{{ note() }}</span>
    <div role="status">
      @if (now.busy()) {
        <p class="hint">{{ waiting() || t('module.searching') }}</p>
      } @else if (now.problem(); as text) {
        <p class="problem">{{ text }}</p>
      } @else if (now.hits(); as hits) {
        <p class="hint">
          {{
            hits.length === 0
              ? t('module.noHits')
              : hits.length === 1
                ? t('module.hit')
                : t('module.hits', { count: hits.length })
          }}
        </p>
      }
    </div>
    @if (now.hits(); as hits) {
      <ul class="hits">
        @for (hit of hits; track $index) {
          <li class="hit">
            <ng-container
              [ngTemplateOutlet]="body()"
              [ngTemplateOutletContext]="{ $implicit: hit }"
            />
          </li>
        }
      </ul>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 0.375rem;
    }

    .ask {
      display: flex;
      flex-wrap: wrap;
      align-items: end;
      gap: 0.75rem;
    }

    .text {
      flex: 1 1 11rem;
      min-width: 0;
    }

    .problem {
      font-size: 0.875rem;
      font-weight: 600;
    }

    .hits {
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .hit {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.5rem 0;
      border-top: 1px solid var(--color-line);
      overflow-wrap: anywhere;
    }
  `,
})
export class ModuleSearchComponent {
  readonly search = input.required<ModuleSearch<unknown>>();
  /** The id of the field. */
  readonly name = input.required<string>();
  readonly label = input.required<string>();
  readonly note = input('');
  /** While it takes longer than usual. */
  readonly waiting = input<string>();
  protected readonly body = contentChild.required<TemplateRef<{ $implicit: unknown }>>(
    TemplateRef,
    {
      // an `@for` in the other field is a template as well
      descendants: false,
    },
  );
  protected readonly t = inject(TextService).t;
}
