import { Component, ElementRef, computed, inject, input, output, viewChild } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import type { LanguageCode, PropertyDto } from '@gxp/api-client';

import { TextService } from '../i18n/text.service';
import { Placeholder, exampleOf, insertionPoint } from './placeholders';

export type LocalizedControls = FormGroup<Record<LanguageCode, FormControl<string>>>;

/**
 * A text for the guests in the language that is chosen for the whole page. Its input has the id
 * `{name}.{language}`. The placeholders are offered at the field that was used last, so that the
 * page doesn't move when somebody leaves it.
 */
@Component({
  selector: 'app-guest-text-field',
  imports: [ReactiveFormsModule],
  template: `
    @let id = name() + '.' + language();
    @let control = texts().controls[language()];
    <label class="field__label" [for]="id">{{ label() }}</label>
    @if (long()) {
      <textarea
        #input
        class="field__input long"
        rows="3"
        [id]="id"
        [lang]="language()"
        [formControl]="control"
        [attr.aria-describedby]="id + '-note'"
        [attr.aria-invalid]="!!problem()"
        (focus)="used.emit()"
      ></textarea>
    } @else {
      <input
        #input
        class="field__input"
        autocomplete="off"
        [id]="id"
        [lang]="language()"
        [formControl]="control"
        [attr.aria-describedby]="id + '-note'"
        [attr.aria-invalid]="!!problem()"
        (focus)="used.emit()"
      />
    }
    <span class="field__note" [id]="id + '-note'">
      @if (problem(); as text) {
        <span class="problem">{{ text }}</span>
      }
      @if (instead(); as text) {
        <span class="line">{{ t('guestText.instead', { text }) }}</span>
      } @else if (example(); as text) {
        <span class="line">{{ t('guestText.example', { text }) }}</span>
      }
      @if (max(); as max) {
        <span class="line">{{
          t('guestText.length', { count: values()[language()].length, max })
        }}</span>
      }
    </span>
    @if (current()) {
      <div class="insert" role="group" [attr.aria-label]="t('guestText.insert')">
        <span class="field__note">{{ t('guestText.insert') }}</span>
        <!-- without preventDefault the field would lose the focus, and the phone its keyboard -->
        @for (placeholder of placeholders(); track placeholder.key) {
          <button
            type="button"
            class="button"
            (mousedown)="$event.preventDefault()"
            (click)="insert(placeholder)"
          >
            {{ t(placeholder.label) }}
          </button>
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 0.375rem;
    }

    .long {
      padding-block: 0.625rem;
      line-height: 1.4;
      resize: vertical;
    }

    .line {
      display: block;
      overflow-wrap: anywhere;
    }

    .insert {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
      margin-top: 0.25rem;
    }

    .insert .button {
      padding: 0 0.75rem;
      border-color: var(--color-line);
      font-size: 0.875rem;
    }
  `,
})
export class GuestTextFieldComponent {
  readonly name = input.required<string>();
  readonly label = input.required<string>();
  readonly texts = input.required<LocalizedControls>();
  readonly language = input.required<LanguageCode>();
  /** For the example, and for the language that steps in for a missing text. */
  readonly property = input.required<PropertyDto>();
  /** What the fields hold now. */
  readonly values = input.required<Record<LanguageCode, string>>();
  readonly placeholders = input.required<readonly Placeholder[]>();
  readonly long = input(false);
  /** How many characters the box takes. */
  readonly max = input<number>();
  readonly problem = input<string>();
  /** Whether it is the one that offers its placeholders. */
  readonly current = input(false);
  readonly used = output<void>();

  protected readonly t = inject(TextService).t;
  private readonly field =
    viewChild.required<ElementRef<HTMLInputElement | HTMLTextAreaElement>>('input');

  protected readonly example = computed(() =>
    exampleOf(this.values()[this.language()], this.language(), this.property()),
  );
  /** What guests read as long as this language has no text. */
  protected readonly instead = computed(() => {
    const { mainLanguage } = this.property();
    const text = this.values()[mainLanguage].trim();
    return this.language() !== mainLanguage && !this.values()[this.language()].trim()
      ? (exampleOf(text, mainLanguage, this.property()) ?? text)
      : undefined;
  });

  protected insert({ key }: Placeholder): void {
    const field = this.field().nativeElement;
    const { from, to } = insertionPoint(
      field.value,
      field.selectionStart ?? field.value.length,
      field.selectionEnd ?? field.value.length,
    );
    field.setRangeText(`{${key}}`, from, to, 'end');
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.focus();
  }
}
