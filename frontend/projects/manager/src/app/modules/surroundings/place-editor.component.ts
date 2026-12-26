import {
  Component,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormControl, NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatDialog } from '@angular/material/dialog';

import {
  ArrangeItem,
  ArrangeListComponent,
  Coordinates,
  Day,
  FormState,
  GuestTextFieldComponent,
  HOUSE_DATES,
  LanguageCode,
  LanguageSwitchComponent,
  PLACEHOLDERS,
  PanelComponent,
  Problems,
  PropertyDto,
  TEXT_LANGUAGES,
  TextService,
  ThumbnailDirective,
  confirmed,
  pickImage,
} from '../../core/modules/module-api';
import {
  CATEGORIES,
  Facts,
  MAX_ADDRESS,
  MAX_IMAGES,
  MAX_NAME,
  MAX_NOTE,
  MAX_OFFER,
  MAX_REDEMPTION,
  OwnFacts,
  PLACE_FIELDS,
  Place,
  PlaceField,
  TextField,
  hasBenefit,
  incompletePlaces,
  linkOf,
  placeProblems,
} from './place';
import { metresBetween } from './position';
import { PositionFieldComponent } from './position-field.component';
import { surroundingsWords } from './words';

/** The form has the fields of an own place also when they don't show. */
type PlaceForm = OwnFacts & Omit<Place, 'key' | 'own'>;

const NO_FACTS: OwnFacts = { name: '', category: null, position: '', address: '', phone: '' };

/**
 * One place, adopted or the manager's own. It hands what was entered to the page, which saves it
 * together with everything else.
 */
@Component({
  selector: 'app-place-editor',
  imports: [
    ArrangeListComponent,
    GuestTextFieldComponent,
    LanguageSwitchComponent,
    MatDatepickerModule,
    PanelComponent,
    PositionFieldComponent,
    ReactiveFormsModule,
    ThumbnailDirective,
  ],
  providers: HOUSE_DATES,
  templateUrl: './place-editor.component.html',
  styleUrl: './place-editor.component.css',
})
export class PlaceEditorComponent {
  readonly place = input.required<Place>();
  readonly facts = input<Facts>();
  /** It is not in the list yet. */
  readonly isNew = input.required<boolean>();
  readonly property = input.required<PropertyDto>();
  /** Where the property is. */
  readonly base = input<Coordinates>();
  readonly today = input.required<Day>();
  readonly language = model.required<LanguageCode>();
  readonly taken = output<Place>();
  readonly removed = output<void>();
  readonly closed = output<void>();

  private readonly dialogs = inject(MatDialog);
  private readonly appText = inject(TextService).t;
  private readonly words = surroundingsWords();
  protected readonly t = this.words.t;
  protected readonly categories = CATEGORIES;
  protected readonly placeholders = PLACEHOLDERS;
  protected readonly maxName = MAX_NAME;
  protected readonly maxAddress = MAX_ADDRESS;
  protected readonly maxImages = MAX_IMAGES;
  protected readonly benefitTexts = ['offer', 'redemption'] as const;
  protected readonly max = { note: MAX_NOTE, offer: MAX_OFFER, redemption: MAX_REDEMPTION };

  private readonly builder = inject(NonNullableFormBuilder);
  protected readonly form = this.builder.group({
    name: '',
    category: new FormControl<OwnFacts['category']>(null),
    position: '',
    address: '',
    phone: '',
    note: this.builder.group({ de: '', en: '' }),
    images: new FormControl<number[]>([], { nonNullable: true }),
    recommended: false,
    partner: false,
    link: '',
    offer: this.builder.group({ de: '', en: '' }),
    redemption: this.builder.group({ de: '', en: '' }),
    lastDay: new FormControl<Day | null>(null),
  });
  protected readonly state = new FormState<PlaceForm, PlaceField>(this.form, {
    name: 'surroundings-place',
    fields: PLACE_FIELDS,
    explain: () => undefined,
  });
  /** The text field that offers its placeholders. */
  protected readonly current = signal<TextField | undefined>(undefined);

  protected readonly title = computed(
    () =>
      (this.place().own ? this.place().own!.name : this.facts()?.name) ||
      this.t(this.place().own ? 'ownPlace' : 'place'),
  );
  /** What the map data say; an own place has fields instead. */
  protected readonly lines = computed(() => {
    const { category, at, address, phone } = this.facts() ?? { gone: false };
    const base = this.base();
    return [
      [
        ...(category ? [this.t(category)] : []),
        ...(at && base ? [this.words.distance(metresBetween(base, at))] : []),
      ].join(' · '),
      address,
      phone,
    ].filter((line) => line);
  });
  protected readonly images = computed(() =>
    this.state.values().images.map((id, index): ArrangeItem => ({
      key: String(id),
      name: this.t('image', { number: index + 1 }),
      movable: true,
      removable: true,
      notes: [],
    })),
  );
  protected readonly incomplete = computed(() =>
    incompletePlaces([this.entered(this.state.values())], this.property()),
  );
  protected readonly isOver = computed(() => {
    const { lastDay } = this.state.values();
    return !!lastDay && lastDay < this.today();
  });

  constructor() {
    effect(() => {
      const { key: _, own, ...extras } = this.place();
      untracked(() => {
        this.state.fill({ ...(own ?? NO_FACTS), ...extras });
        // also names what a place already lacks, for example since another language is the main one
        if (!this.isNew()) {
          this.state.problems.set(this.check());
        }
      });
    });
    for (const text of ['offer', 'redemption'] as const) {
      // whether one of them may be empty depends on the others
      this.form.controls[text].valueChanges.subscribe(() => this.solvedBenefit());
    }
    this.form.controls.lastDay.valueChanges.subscribe(() => this.solvedBenefit());
  }

  protected textProblem(field: TextField): string | undefined {
    return this.state.problems()[`${field}.${this.language()}`];
  }

  protected completeLink(): void {
    const { link } = this.form.controls;
    if (linkOf(link.value) !== link.value) {
      link.setValue(linkOf(link.value));
    }
  }

  protected async addImage(): Promise<void> {
    const id = await pickImage(this.dialogs, {
      kind: 'PLACE',
      title: this.t('addImage'),
      hint: this.t('imageHint'),
    });
    const { images } = this.form.controls;
    if (id !== undefined && !images.value.includes(id)) {
      images.setValue([...images.value, id]);
    }
  }

  protected arrangeImages(keys: readonly string[]): void {
    this.form.controls.images.setValue(keys.map(Number));
  }

  protected removeImage(key: string): void {
    const { images } = this.form.controls;
    images.setValue(images.value.filter((id) => id !== Number(key)));
  }

  protected take(): void {
    const problems = this.check();
    const fields = PLACE_FIELDS.filter((field) => problems[field]);
    if (fields.length > 0) {
      this.language.set(this.languageOf(fields[0]!));
      this.state.show(problems);
      return;
    }
    // the page says from now on that it is not saved
    this.state.settle();
    this.taken.emit(this.entered(this.form.getRawValue()));
  }

  protected async remove(): Promise<void> {
    const yes = await confirmed(this.dialogs, {
      title: this.t('removeTitle', { place: this.title() }),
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

  private entered({ name, category, position, address, phone, ...extras }: PlaceForm): Place {
    const { key, own } = this.place();
    return { key, own: own && { name, category, position, address, phone }, ...extras };
  }

  private check(): Problems<PlaceField> {
    const place = this.entered(this.form.getRawValue());
    return {
      ...placeProblems(place, this.property(), this.t, this.appText),
      // what is no date has no value
      ...(this.form.controls.lastDay.hasError('matDatepickerParse') && {
        lastDay: this.t('lastDayWrong'),
      }),
    };
  }

  private solvedBenefit(): void {
    if (!hasBenefit(this.form.getRawValue())) {
      for (const language of TEXT_LANGUAGES) {
        this.state.solved(`offer.${language}`);
        this.state.solved(`redemption.${language}`);
      }
    }
  }

  /** The language to show the first problem in. */
  private languageOf(field: PlaceField): LanguageCode {
    return TEXT_LANGUAGES.find((language) => field.endsWith(`.${language}`)) ?? this.language();
  }
}
