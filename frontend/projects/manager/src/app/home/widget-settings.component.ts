import { Component, computed, inject, signal } from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import type { WidgetFieldDto } from '@gxp/api-client';
import { firstValueFrom } from 'rxjs';

import { textIn } from '../core/guest-app/sections';
import { TextService } from '../core/i18n/text.service';
import { WidgetValues, choicesOf, settle, shownFields } from './widget-values';

interface Subject {
  readonly title: string;
  readonly fields: readonly WidgetFieldDto[];
  readonly values: WidgetValues;
}

/** The start values of a widget. What there is to set is up to its module. */
@Component({
  selector: 'app-widget-settings',
  imports: [MatDialogModule],
  template: `
    <form class="dialog" novalidate (submit)="$event.preventDefault(); dialog.close(values())">
      <h2 mat-dialog-title class="dialog__title">{{ subject.title }}</h2>
      <p class="hint">{{ t('home.startValues') }}</p>
      <div class="form fields">
        @for (field of fields(); track field.name) {
          @if (field.choices) {
            <fieldset class="field">
              <legend class="field__label">{{ field.label }}</legend>
              @if (field.hint; as hint) {
                <p class="field__note hint">{{ hint }}</p>
              }
              @for (choice of field.choices; track choice.value) {
                <label class="choice">
                  <input
                    [type]="field.single ? 'radio' : 'checkbox'"
                    [name]="field.name"
                    [value]="choice.value"
                    [checked]="choice.on"
                    (change)="choose(field.name, field.single, choice.value)"
                  />
                  {{ choice.label }}
                </label>
              }
            </fieldset>
          } @else {
            <label class="choice">
              <input
                type="checkbox"
                [name]="field.name"
                [checked]="field.on"
                (change)="choose(field.name, false, 'true')"
              />
              {{ field.label }}
            </label>
          }
        }
      </div>
      <div class="dialog__actions">
        <button type="button" class="button" mat-dialog-close>{{ t('page.cancel') }}</button>
        <button type="submit" class="button button--primary">{{ t('page.take') }}</button>
      </div>
    </form>
  `,
  styles: `
    .fields {
      margin: 1rem 0;
    }

    fieldset {
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }

    legend {
      padding: 0;
    }

    .choice {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      min-height: var(--size-target);
      overflow-wrap: anywhere;
      cursor: pointer;
    }

    input {
      flex: none;
      width: 1.25rem;
      height: 1.25rem;
      margin: 0;
      accent-color: var(--color-accent);
    }
  `,
})
export class WidgetSettingsComponent {
  protected readonly subject = inject<Subject>(MAT_DIALOG_DATA);
  protected readonly dialog =
    inject<MatDialogRef<WidgetSettingsComponent, WidgetValues>>(MatDialogRef);
  private readonly texts = inject(TextService);
  protected readonly t = this.texts.t;

  /** Also what doesn't count with the current choice of another field; it comes back with that one. */
  private readonly chosen = signal(this.subject.values);
  protected readonly values = computed(() => settle(this.subject.fields, this.chosen()));

  protected readonly fields = computed(() => {
    const values = this.values();
    const language = this.texts.language();
    return shownFields(this.subject.fields, values).map((field) => ({
      name: field.name,
      label: textIn(field.label, language),
      hint: field.hint ? textIn(field.hint, language) : undefined,
      single: field.kind === 'single',
      on: values[field.name]!.length > 0,
      choices:
        field.kind === 'toggle'
          ? undefined
          : choicesOf(field, values).map(({ value, label }) => ({
              value,
              label: textIn(label, language),
              on: values[field.name]!.includes(value),
            })),
    }));
  });

  protected choose(name: string, single: boolean, value: string): void {
    const before = this.values()[name]!;
    this.chosen.update((all) => ({
      ...all,
      [name]: single
        ? [value]
        : before.includes(value)
          ? before.filter((other) => other !== value)
          : [...before, value],
    }));
  }
}

/** The values of all fields; undefined when somebody closed it. */
export function askForSettings(
  dialogs: MatDialog,
  subject: Subject,
): Promise<WidgetValues | undefined> {
  const dialog = dialogs.open<WidgetSettingsComponent, Subject, WidgetValues>(
    WidgetSettingsComponent,
    { data: subject, panelClass: 'sheet', autoFocus: 'first-heading' },
  );
  return firstValueFrom(dialog.afterClosed());
}
