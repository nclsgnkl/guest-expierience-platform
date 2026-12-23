import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  viewChild,
} from '@angular/core';
import { NgIcon } from '@ng-icons/core';

import { PropertyContentService } from '../../../core/content/property-content.service';
import {
  choicesOf,
  sameValues,
  settle,
  shownFields,
  type SettingField,
  type SettingValues,
  type WidgetSettings,
} from '../../../core/content/widget-settings';
import { TranslationService } from '../../../core/i18n/translation.service';
import { LoadingSpinnerComponent } from '../../../core/modules/loading-spinner.component';
import { WidgetListDirective } from '../../../core/modules/widget-list.directive';

/** Choices with labels up to this long stand as tiles. */
const SHORT_LABEL = 4;

const SYMBOLS = {
  single: { on: 'phosphorRadioButton', off: 'phosphorCircle' },
  multiple: { on: 'phosphorCheckSquare', off: 'phosphorSquare' },
};

/**
 * The back of a widget, the same for every one
 * (`docs/design/screens-inhouse/module-system.md` -> Settings side). It keeps what
 * the guest chooses until "done".
 */
@Component({
  selector: 'app-widget-settings',
  imports: [LoadingSpinnerComponent, NgIcon, WidgetListDirective],
  templateUrl: './widget-settings.component.html',
  styleUrl: './widget-settings.component.css',
})
export class WidgetSettingsComponent {
  readonly title = input.required<string>();
  /** The same ones while it is open, whatever the box says meanwhile. */
  readonly settings = input.required<WidgetSettings>();
  /** Without the box nothing can be chosen. */
  readonly locked = input(false);
  readonly saving = input(false);
  /** Higher than there is room for. */
  readonly long = input(false);

  /** The values of all fields, or `null` when nothing was changed. */
  readonly done = output<SettingValues | null>();
  /** What it would need, in px. */
  readonly resized = output<number>();

  protected readonly t = inject(TranslationService).t;
  private readonly content = inject(PropertyContentService);
  private readonly head = viewChild.required<ElementRef<HTMLElement>>('head');
  private readonly inner = viewChild.required<ElementRef<HTMLElement>>('inner');
  private readonly foot = viewChild.required<ElementRef<HTMLElement>>('foot');

  /** With what does not count at the moment; it comes back with the deciding choice. */
  private readonly chosen = linkedSignal(() => this.settings().values);
  private readonly values = computed(() => settle(this.settings(), this.chosen()));

  protected readonly fields = computed(() => {
    const values = this.values();
    return shownFields(this.settings(), values).map((field) => {
      const chosen = values[field.name]!;
      const choices = choicesOf(field, values).map(({ value, label }) => ({
        value,
        label: this.content.text(label),
        on: chosen.includes(value),
      }));
      return {
        field,
        label: this.content.text(field.label),
        on: chosen.length > 0,
        hint:
          chosen.length === 0 && field.hint !== null
            ? this.content.text(field.hint)
            : this.t('widget.settings.chosen', { n: chosen.length }),
        choices,
        short: choices.every(({ label }) => label.length <= SHORT_LABEL),
        symbols: field.kind === 'toggle' ? null : SYMBOLS[field.kind],
      };
    });
  });

  constructor() {
    const observer = new ResizeObserver(() => this.resized.emit(this.height()));
    afterNextRender({ read: () => observer.observe(this.inner().nativeElement) });
    inject(DestroyRef).onDestroy(() => observer.disconnect());
  }

  height(): number {
    const parts = [this.head(), this.inner(), this.foot()];
    // and the borders: of the side itself and of the fields
    return parts.reduce((sum, part) => sum + part.nativeElement.offsetHeight, 4);
  }

  protected choose(field: SettingField, value: string): void {
    this.chosen.update((all) => {
      const before = all[field.name] ?? [];
      const on = before.includes(value);
      return {
        ...all,
        [field.name]:
          field.kind === 'single'
            ? [value]
            : on
              ? before.filter((other) => other !== value)
              : [...before, value],
      };
    });
  }

  protected finish(): void {
    const settings = this.settings();
    const values = this.values();
    this.done.emit(sameValues(values, settle(settings, settings.values)) ? null : values);
  }
}
