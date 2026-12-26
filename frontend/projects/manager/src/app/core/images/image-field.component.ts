import { Component, inject, input, signal } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import type { AssetKind } from '@gxp/api-client';

import { TextKey, TextService } from '../i18n/text.service';
import { pickImage } from './image-picker.component';
import { ThumbnailDirective } from './thumbnail.directive';

/**
 * One image in a form; its value is the id, or `null` for none. The images themselves are
 * uploaded at once, only which one is used waits for the form to be saved.
 */
@Component({
  selector: 'app-image-field',
  imports: [ThumbnailDirective],
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: ImageFieldComponent, multi: true }],
  template: `
    <span class="field__label" [id]="name() + '-label'">{{ t(label()) }}</span>
    <div class="content">
      <div class="picture" [class.picture--none]="value() === null">
        @if (value() ?? fallback(); as id) {
          <img class="image picture-ground" [appThumbnail]="id" alt="" />
        }
      </div>
      <div class="actions">
        @if (value() === null) {
          <span class="field__note">{{ t(none()) }}</span>
        }
        <button
          type="button"
          class="button"
          [id]="name()"
          [attr.aria-describedby]="name() + '-label ' + name() + '-note'"
          [attr.aria-invalid]="!!problem()"
          (click)="pick()"
        >
          {{ t(value() === null ? choose() : 'image.change') }}
        </button>
        @if (value() !== null) {
          <button
            type="button"
            class="button button--plain"
            [attr.aria-describedby]="name() + '-label'"
            (click)="set(null)"
          >
            {{ t(remove()) }}
          </button>
        }
      </div>
    </div>
    <span class="field__note" [id]="name() + '-note'"
      ><span class="problem">{{ problem() }}</span></span
    >
  `,
  styles: `
    :host {
      display: grid;
      gap: 0.375rem;
    }

    .content {
      display: flex;
      align-items: center;
      gap: 1rem;
    }

    .picture {
      flex: none;
      width: 8rem;
      height: 6rem;
      overflow: hidden;
      border: 1px solid var(--color-line);
      border-radius: 0.5rem;
      background: var(--color-neutral-surface);
    }

    .picture--none .image {
      opacity: 0.5;
    }

    .image {
      display: block;
      width: 100%;
      height: 100%;
    }

    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
    }

    .actions .field__note {
      width: 100%;
    }
  `,
})
export class ImageFieldComponent implements ControlValueAccessor {
  /** The id of its button, as `FormState` looks for it. */
  readonly name = input.required<string>();
  readonly kind = input.required<AssetKind>();
  readonly label = input.required<TextKey>();
  /** What its button and the dialog say while there is no image. */
  readonly choose = input.required<TextKey>();
  readonly hint = input.required<TextKey>();
  /** What no image means, and the way back to it. */
  readonly none = input<TextKey>('image.none');
  readonly remove = input<TextKey>('image.remove');
  /** The image that shows instead of none. */
  readonly fallback = input<number>();
  readonly problem = input<string>();

  private readonly dialogs = inject(MatDialog);
  protected readonly t = inject(TextService).t;
  protected readonly value = signal<number | null>(null);
  private changed: (value: number | null) => void = () => undefined;
  private touched: () => void = () => undefined;

  writeValue(value: number | null): void {
    this.value.set(value);
  }

  registerOnChange(changed: (value: number | null) => void): void {
    this.changed = changed;
  }

  registerOnTouched(touched: () => void): void {
    this.touched = touched;
  }

  protected set(value: number | null): void {
    this.value.set(value);
    this.changed(value);
    this.touched();
  }

  protected async pick(): Promise<void> {
    const id = await pickImage(this.dialogs, {
      kind: this.kind(),
      title: this.t(this.choose()),
      hint: this.t(this.hint()),
    });
    if (id !== undefined) {
      this.set(id);
    }
  }
}
