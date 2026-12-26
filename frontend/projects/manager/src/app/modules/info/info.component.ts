import {
  Component,
  DOCUMENT,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormControl, NonNullableFormBuilder } from '@angular/forms';
import { InfoModuleContentDto, ManagerModuleInfoService } from '@gxp/api-client';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { phosphorPlus } from '@ng-icons/phosphor-icons/regular';

import {
  ArrangeItem,
  ArrangeListComponent,
  GuestTextFieldComponent,
  LanguageCode,
  LanguageSwitchComponent,
  LocalizedText,
  ModuleEdit,
  ModulePageComponent,
  PLACEHOLDERS,
  Problems,
  PropertyDto,
  TEXT_LANGUAGES,
  TextService,
  incompleteLanguages,
  localized,
  moduleTexts,
  textProblems,
  written,
} from '../../core/modules/module-api';
import { INFO_TEXTS } from './info.texts';

interface Row {
  label: LocalizedText;
  value: LocalizedText;
}
/**
 * Every row keeps its fields while the order changes, so that nothing loses the focus or its
 * problem: there are as many as the box takes, and `order` names those in use.
 */
interface InfoForm {
  rows: Row[];
  order: number[];
}
type Part = keyof Row;
type Field = `rows.${number}.${Part}.${LanguageCode}`;

/** As the box has them. */
const MAX_ROWS = 10;
const MAX_TEXT = 240;

const PARTS: readonly Part[] = ['label', 'value'];
const PLACES = Array.from({ length: MAX_ROWS }, (_, index) => index);
const EMPTY: Row = { label: localized(null), value: localized(null) };

/** What guests want to know about the house, as rows of a subject and a text. */
@Component({
  selector: 'app-info',
  imports: [
    ArrangeListComponent,
    GuestTextFieldComponent,
    LanguageSwitchComponent,
    ModulePageComponent,
    NgIcon,
  ],
  templateUrl: './info.component.html',
  styleUrl: './info.component.css',
  viewProviders: [provideIcons({ phosphorPlus })],
})
export class InfoComponent {
  private readonly api = inject(ManagerModuleInfoService);
  private readonly builder = inject(NonNullableFormBuilder);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly appText = inject(TextService).t;
  protected readonly t = moduleTexts(INFO_TEXTS);
  protected readonly placeholders = PLACEHOLDERS;
  protected readonly parts = PARTS;
  protected readonly maxText = MAX_TEXT;
  protected readonly maxRows = MAX_ROWS;

  protected readonly form = this.builder.group({
    rows: this.builder.array(PLACES.map(() => this.fieldsOfRow())),
    order: new FormControl<number[]>([], { nonNullable: true }),
  });
  protected readonly edit = new ModuleEdit<InfoModuleContentDto, InfoForm, Field>({
    key: 'info',
    form: this.form,
    fields: () => this.fields(),
    read: () => this.api.getInfoModuleContent('response'),
    write: (content, version) => this.api.updateInfoModuleContent(content, version, 'response'),
    empty: { rows: [] },
    valuesOf: ({ rows }) => ({
      rows: PLACES.map((place) => {
        const row = rows[place];
        return row ? { label: localized(row.label), value: localized(row.value) } : EMPTY;
      }),
      order: rows.map((_, index) => index),
    }),
    contentOf: ({ rows, order }) => ({
      rows: order
        .map((place) => rows[place]!)
        .filter(hasText)
        .map(({ label, value }) => ({ label: written(label), value: written(value) })),
    }),
    check: (values, property) => this.check(values, property),
  });

  /** The text field that offers its placeholders. */
  protected readonly current = signal<string | undefined>(undefined);
  protected readonly rows = computed(() => this.edit.state.values().rows);
  protected readonly items = computed(() =>
    this.edit.state.values().order.map((place, index): ArrangeItem => {
      const { label } = this.rows()[place]!;
      return {
        key: String(place),
        name: label[this.edit.language()].trim() || this.t('row', { number: index + 1 }),
        movable: true,
        removable: true,
        notes: [],
      };
    }),
  );
  protected readonly incomplete = computed(() =>
    incompleteLanguages(
      this.edit.state
        .values()
        .order.flatMap((place) => PARTS.map((part) => this.rows()[place]![part])),
      this.edit.property(),
    ),
  );

  protected add(): void {
    const { order } = this.form.getRawValue();
    const place = PLACES.find((candidate) => !order.includes(candidate))!;
    this.form.controls.order.setValue([...order, place]);
    const field = `info-rows.${place}.label.${this.edit.language()}`;
    afterNextRender(() => this.document.getElementById(field)?.focus(), {
      injector: this.injector,
    });
  }

  protected remove(key: string): void {
    const place = Number(key);
    this.form.controls.rows.at(place).setValue(EMPTY);
    this.arrange(
      this.items()
        .map((item) => item.key)
        .filter((other) => other !== key),
    );
  }

  protected arrange(keys: readonly string[]): void {
    this.form.controls.order.setValue(keys.map(Number));
  }

  protected fieldName(key: string, part: Part): string {
    return `rows.${key}.${part}`;
  }

  private fieldsOfRow() {
    return this.builder.group({
      label: this.builder.group({ de: '', en: '' }),
      value: this.builder.group({ de: '', en: '' }),
    });
  }

  /** All of them, those that show first and in their order. */
  private fields(): Field[] {
    const { order } = this.form.getRawValue();
    return [...order, ...PLACES.filter((place) => !order.includes(place))].flatMap((place) =>
      PARTS.flatMap((part) =>
        TEXT_LANGUAGES.map((language): Field => `rows.${place}.${part}.${language}`),
      ),
    );
  }

  private check({ rows, order }: InfoForm, { mainLanguage }: PropertyDto): Problems<Field> {
    const problems: Problems<Field> = {};
    for (const place of order.filter((used) => hasText(rows[used]!))) {
      for (const part of PARTS) {
        const rules = { mainLanguage, placeholders: PLACEHOLDERS, max: MAX_TEXT };
        const name = `rows.${place}.${part}` as const;
        Object.assign(problems, textProblems(name, rows[place]![part], rules, this.appText));
      }
    }
    return problems;
  }
}

/** One without any is left out. */
function hasText({ label, value }: Row): boolean {
  return [label, value].some((texts) => TEXT_LANGUAGES.some((language) => texts[language].trim()));
}
