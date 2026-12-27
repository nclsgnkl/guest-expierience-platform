import {
  Component,
  DOCUMENT,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormControl, NonNullableFormBuilder } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { InfoModuleRowDto } from '@gxp/api-client';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { phosphorPlus } from '@ng-icons/phosphor-icons/regular';

import {
  ArrangeItem,
  ArrangeListComponent,
  FormState,
  GuestTextFieldComponent,
  LanguageCode,
  LanguageSwitchComponent,
  PLACEHOLDERS,
  PanelComponent,
  Problems,
  PropertyDto,
  TEXT_LANGUAGES,
  TextService,
  confirmed,
  localized,
  moduleTexts,
} from '../../core/modules/module-api';
import { INFO_TEXTS } from './info.texts';
import {
  EMPTY_ROW,
  Link,
  MAX_LINKS,
  MAX_ROWS,
  MAX_TEXT,
  MAX_TITLE,
  PARTS,
  Part,
  Row,
  RowStyle,
  Topic,
  TopicField,
  hasText,
  incompleteTopics,
  topicProblems,
} from './topic';

/** A section that a topic can point to. */
export interface LinkTarget {
  readonly key: Link;
  readonly name: string;
  /** Whether it is in the menu of the property. */
  readonly on: boolean;
}

/**
 * Every row keeps its fields while the order changes, so that nothing loses the focus or its
 * problem: there are as many as the box takes, and `order` names those in use.
 */
interface TopicForm {
  title: Topic['title'];
  lede: Topic['lede'];
  rows: Row[];
  order: number[];
  links: Link[];
}

const PLACES = Array.from({ length: MAX_ROWS }, (_, index) => index);

/** One topic. It hands what was entered to the page, which saves it with everything else. */
@Component({
  selector: 'app-topic-editor',
  imports: [
    ArrangeListComponent,
    GuestTextFieldComponent,
    LanguageSwitchComponent,
    NgIcon,
    PanelComponent,
  ],
  templateUrl: './topic-editor.component.html',
  styleUrl: './topic-editor.component.css',
  viewProviders: [provideIcons({ phosphorPlus })],
})
export class TopicEditorComponent {
  readonly topic = input.required<Topic>();
  /** It is not in the list yet. */
  readonly isNew = input.required<boolean>();
  readonly property = input.required<PropertyDto>();
  readonly targets = input.required<readonly LinkTarget[]>();
  readonly language = model.required<LanguageCode>();
  readonly taken = output<Topic>();
  readonly removed = output<void>();
  readonly closed = output<void>();

  private readonly builder = inject(NonNullableFormBuilder);
  private readonly dialogs = inject(MatDialog);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly appText = inject(TextService).t;
  protected readonly t = moduleTexts(INFO_TEXTS);
  protected readonly placeholders = PLACEHOLDERS;
  protected readonly parts = PARTS;
  protected readonly styles = Object.values(InfoModuleRowDto.StyleEnum);
  protected readonly maxTitle = MAX_TITLE;
  protected readonly maxText = MAX_TEXT;
  protected readonly maxRows = MAX_ROWS;
  protected readonly maxLinks = MAX_LINKS;

  protected readonly form = this.builder.group({
    title: this.builder.group({ de: '', en: '' }),
    lede: this.builder.group({ de: '', en: '' }),
    rows: this.builder.array(PLACES.map(() => this.fieldsOfRow())),
    order: new FormControl<number[]>([], { nonNullable: true }),
    links: new FormControl<Link[]>([], { nonNullable: true }),
  });
  protected readonly state = new FormState<TopicForm, TopicField>(this.form, {
    name: 'info-topic',
    fields: () => this.fields(),
    explain: () => undefined,
  });
  /** The text field that offers its placeholders. */
  protected readonly current = signal<string | undefined>(undefined);

  protected readonly name = computed(() => {
    if (this.isNew()) {
      return this.t('newTopic');
    }
    // it may lack the title in what is the main language now
    const { title } = this.topic();
    return title[this.property().mainLanguage] || title.de || title.en;
  });
  protected readonly values = this.state.values;
  protected readonly rows = computed(() =>
    this.values().order.map((place, index): ArrangeItem => {
      const { label } = this.values().rows[place]!;
      return {
        key: String(place),
        name: label[this.language()].trim() || this.t('row', { number: index + 1 }),
        movable: true,
        removable: true,
        notes: [],
      };
    }),
  );
  protected readonly incomplete = computed(() =>
    incompleteTopics([this.entered(this.values())], this.property()),
  );

  constructor() {
    effect(() => {
      const { title, lede, rows, links } = this.topic();
      untracked(() => {
        this.state.fill({
          title,
          lede,
          rows: PLACES.map((place) => rows[place] ?? EMPTY_ROW),
          order: PLACES.slice(0, rows.length),
          links,
        });
        // also names what a topic already lacks, for example since another language is the main one
        if (!this.isNew()) {
          this.state.problems.set(this.check());
        }
      });
    });
    // with a row the lede may stay empty
    this.form.controls.order.valueChanges.subscribe(() => {
      for (const language of TEXT_LANGUAGES) {
        if (this.state.problems()[`lede.${language}`] === this.t('needsContent')) {
          this.state.solved(`lede.${language}`);
        }
      }
    });
  }

  protected textProblem(name: string): string | undefined {
    return this.state.problems()[`${name}.${this.language()}` as TopicField];
  }

  protected fieldName(key: string, part: Part): string {
    return `rows.${key}.${part}`;
  }

  protected addRow(): void {
    const { order } = this.form.getRawValue();
    const place = PLACES.find((candidate) => !order.includes(candidate))!;
    this.form.controls.order.setValue([...order, place]);
    const field = `info-topic-rows.${place}.label.${this.language()}`;
    afterNextRender(() => this.document.getElementById(field)?.focus(), {
      injector: this.injector,
    });
  }

  protected removeRow(key: string): void {
    const place = Number(key);
    this.form.controls.rows.at(place).setValue(EMPTY_ROW);
    const { order } = this.form.getRawValue();
    this.form.controls.order.setValue(order.filter((other) => other !== place));
  }

  protected arrangeRows(keys: readonly string[]): void {
    this.form.controls.order.setValue(keys.map(Number));
  }

  protected setStyle(key: string, style: RowStyle): void {
    this.form.controls.rows.at(+key).controls.style.setValue(style);
  }

  protected link(key: Link, isChosen: boolean): void {
    const { links } = this.form.controls;
    links.setValue(isChosen ? [...links.value, key] : links.value.filter((other) => other !== key));
  }

  protected take(): void {
    const problems = this.check();
    const first = this.fields().find((field) => problems[field]);
    if (first) {
      this.language.set(
        TEXT_LANGUAGES.find((language) => first.endsWith(`.${language}`)) ?? this.language(),
      );
      this.state.show(problems);
      return;
    }
    // the page says from now on that it is not saved
    this.state.settle();
    this.taken.emit(this.entered(this.form.getRawValue()));
  }

  protected async remove(): Promise<void> {
    const yes = await confirmed(this.dialogs, {
      title: this.t('removeTitle', { topic: this.name() }),
      text: this.t('removeText'),
      yes: this.t('removeYes'),
      no: this.appText('page.cancel'),
    });
    if (yes) {
      this.state.settle();
      this.removed.emit();
    }
  }

  protected async close(): Promise<void> {
    const leaves =
      !this.state.changed() ||
      (await confirmed(this.dialogs, {
        title: this.appText('unsaved.title'),
        text: this.appText('unsaved.text'),
        yes: this.appText('unsaved.leave'),
        no: this.appText('unsaved.stay'),
      }));
    if (leaves) {
      this.closed.emit();
    }
  }

  private fieldsOfRow() {
    return this.builder.group({
      label: this.builder.group(localized(null)),
      value: this.builder.group(localized(null)),
      style: new FormControl<RowStyle>(EMPTY_ROW.style, { nonNullable: true }),
    });
  }

  /** All of them in the order of the panel, the rows that don't show last. */
  private fields(): TopicField[] {
    const { order } = this.form.getRawValue();
    const texts = (name: string) =>
      TEXT_LANGUAGES.map((language) => `${name}.${language}` as TopicField);
    return [
      ...texts('title'),
      ...texts('lede'),
      ...[...order, ...PLACES.filter((place) => !order.includes(place))].flatMap((place) =>
        PARTS.flatMap((part) => texts(`rows.${place}.${part}`)),
      ),
    ];
  }

  private entered({ title, lede, rows, order, links }: TopicForm): Topic {
    return {
      id: this.topic().id,
      title,
      lede,
      rows: order.map((place) => rows[place]!).filter(hasText),
      links,
    };
  }

  private check(): Problems<TopicField> {
    const values = this.form.getRawValue();
    const places = values.order.filter((place) => hasText(values.rows[place]!));
    return topicProblems(
      this.entered(values),
      this.property(),
      this.t('needsContent'),
      this.appText,
      (index) => places[index]!,
    );
  }
}
