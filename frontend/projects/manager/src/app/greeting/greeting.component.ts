import { HttpErrorResponse } from '@angular/common/http';
import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, FormControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import type { AppearanceMode, LanguageCode, PropertyDto } from '@gxp/api-client';
import { map } from 'rxjs';

import {
  GREETING_TEXTS,
  GreetingField,
  GreetingText,
  STANDBY_TEXTS,
  missingTexts,
} from '../core/guest-texts/greeting-texts';
import { GuestTextFieldComponent } from '../core/guest-texts/guest-text-field.component';
import { LanguageSwitchComponent } from '../core/guest-texts/language-switch.component';
import { unknownPlaceholder } from '../core/guest-texts/placeholders';
import { PropertyEdit } from '../core/house/property-edit';
import { APPEARANCE_TEXTS, LANGUAGE_TEXTS } from '../core/house/start-choices';
import { TextKey, TextService } from '../core/i18n/text.service';
import { ImageFieldComponent } from '../core/images/image-field.component';
import { FormAlertsComponent } from '../core/page/form-alerts.component';
import { FormState, Problems, detailsOf } from '../core/page/form-state';
import { SaveBarComponent } from '../core/page/save-bar.component';
import { errorCode } from '../core/session/attempt';
import { PreviewButtonComponent } from '../preview/preview-button.component';
import { PreviewPaneComponent } from '../preview/preview-pane.component';
import { tooPale } from './colours';

type Colour = 'brandPrimary' | 'brandPrimaryDeep' | 'brandSecondary';
type Texts = Record<GreetingField, Record<LanguageCode, string>>;

interface GreetingForm extends Texts, Record<Colour, string> {
  defaultAppearance: AppearanceMode;
  logoAssetId: number | null;
  artworkAssetId: number | null;
}

type Field = `${GreetingField}.${LanguageCode}` | Exclude<keyof GreetingForm, GreetingField>;

const LANGUAGES: readonly LanguageCode[] = ['de', 'en'];
const TEXTS: readonly GreetingText[] = [...GREETING_TEXTS, ...STANDBY_TEXTS];
const FIELDS: readonly Field[] = [
  ...TEXTS.flatMap(({ field }) => LANGUAGES.map((language): Field => `${field}.${language}`)),
  'brandPrimary',
  'brandPrimaryDeep',
  'brandSecondary',
  'logoAssetId',
  'artworkAssetId',
  'defaultAppearance',
];

/** What greets the guests, and how their screen looks. */
@Component({
  selector: 'app-greeting',
  imports: [
    FormAlertsComponent,
    GuestTextFieldComponent,
    ImageFieldComponent,
    LanguageSwitchComponent,
    PreviewButtonComponent,
    PreviewPaneComponent,
    ReactiveFormsModule,
    RouterLink,
    SaveBarComponent,
  ],
  templateUrl: './greeting.component.html',
  styleUrl: './greeting.component.css',
})
export class GreetingComponent {
  private readonly builder = inject(NonNullableFormBuilder);
  protected readonly t = inject(TextService).t;

  /** From the address: the language whose texts somebody comes for. */
  readonly startLanguage = input<string | undefined>(undefined, { alias: 'language' });
  protected readonly language = signal<LanguageCode>('de');

  protected readonly sections: readonly { title?: TextKey; texts: readonly GreetingText[] }[] = [
    { texts: GREETING_TEXTS },
    { title: 'greeting.standby', texts: STANDBY_TEXTS },
  ];
  protected readonly colours: readonly { field: Colour; label: TextKey }[] = [
    { field: 'brandPrimary', label: 'greeting.primary' },
    { field: 'brandPrimaryDeep', label: 'greeting.primaryDeep' },
    { field: 'brandSecondary', label: 'greeting.secondary' },
  ];

  protected readonly form = this.builder.group({
    heroSubtitle: this.localized(),
    headline: this.localized(),
    paragraph: this.localized(),
    standbyHeadline: this.localized(),
    standbyMessage: this.localized(),
    brandPrimary: '#000000',
    brandPrimaryDeep: '#000000',
    brandSecondary: '#000000',
    defaultAppearance: 'light' as AppearanceMode,
    logoAssetId: new FormControl<number | null>(null),
    artworkAssetId: new FormControl<number | null>(null),
  });
  protected readonly state = new FormState<GreetingForm, Field>(this.form, {
    name: 'greeting',
    fields: FIELDS,
    explain: (error) => this.explain(error),
  });
  protected readonly edit = new PropertyEdit(this.state, valuesOf);

  /** The text field that offers its placeholders. */
  protected readonly current = signal<GreetingField>('headline');
  protected readonly narrow = toSignal(
    inject(BreakpointObserver)
      .observe('(max-width: 47.99rem)')
      .pipe(map(({ matches }) => matches)),
    { requireSync: true },
  );

  private readonly missing = computed(() =>
    LANGUAGES.map((code) => ({ code, texts: missingTexts(this.state.values(), code) })),
  );
  /** The languages guests can choose that lack texts. */
  protected readonly incomplete = computed(() =>
    this.missing()
      .filter(({ code, texts }) => texts.length > 0 && this.isOffered(code))
      .map(({ code }) => code),
  );
  /** About the language that shows. */
  protected readonly languageNote = computed(() => {
    const { mainLanguage } = this.edit.stored()!.property;
    const language = this.t(LANGUAGE_TEXTS[this.language()]);
    if (!this.isOffered(this.language())) {
      return { text: this.t('greeting.notOffered', { language }), link: true };
    }
    return this.language() !== mainLanguage && this.incomplete().includes(this.language())
      ? {
          text: this.t('greeting.incomplete', {
            language,
            main: this.t(LANGUAGE_TEXTS[mainLanguage]),
          }),
        }
      : undefined;
  });
  protected readonly previewLanguage = computed(() =>
    this.isOffered(this.language()) ? this.language() : this.edit.stored()!.property.mainLanguage,
  );
  protected readonly paleColours = computed(() =>
    this.colours
      .filter(({ field }) => tooPale(this.state.values()[field]))
      .map(({ label }) => this.t(label))
      .join(', '),
  );
  protected readonly appearances = computed(() =>
    this.edit
      .stored()!
      .property.appearances.map(({ mode }) => ({ mode, label: APPEARANCE_TEXTS[mode] })),
  );

  constructor() {
    let chosen = false;
    effect(() => {
      const wanted = LANGUAGES.find((code) => code === this.startLanguage());
      const main = this.edit.stored()?.property.mainLanguage;
      if (main && !chosen) {
        chosen = true;
        untracked(() => this.language.set(wanted ?? main));
      }
    });
  }

  protected problem(field: GreetingField): string | undefined {
    return this.state.problems()[`${field}.${this.language()}`];
  }

  protected async save(): Promise<void> {
    if (!this.state.changed()) {
      return;
    }
    const problems = this.check();
    if (Object.keys(problems).length > 0) {
      this.goTo(problems);
      this.state.show(problems);
      return;
    }
    const { logoAssetId, artworkAssetId, ...values } = this.form.getRawValue();
    await this.edit.save({
      ...values,
      ...Object.fromEntries(TEXTS.map(({ field }) => [field, written(values[field])])),
      logoAssetId: logoAssetId ?? undefined,
      artworkAssetId: artworkAssetId ?? undefined,
    });
  }

  private localized() {
    return this.builder.group({ de: '', en: '' });
  }

  private isOffered(language: LanguageCode): boolean {
    return this.edit.stored()!.property.languages.some(({ code }) => code === language);
  }

  private check(): Problems<Field> {
    const { mainLanguage } = this.edit.stored()!.property;
    const values = this.form.getRawValue();
    const problems: Problems<Field> = {};
    for (const { field, placeholders } of TEXTS) {
      for (const language of LANGUAGES) {
        const placeholder = unknownPlaceholder(values[field][language], placeholders);
        if (placeholder) {
          problems[`${field}.${language}`] = this.t('guestText.unknownPlaceholder', {
            placeholder,
          });
        }
      }
      if (!values[field][mainLanguage].trim()) {
        problems[`${field}.${mainLanguage}`] = this.t('guestText.mainMissing', {
          language: this.t(LANGUAGE_TEXTS[mainLanguage]),
        });
      }
    }
    return problems;
  }

  private explain(error: HttpErrorResponse): Problems<Field> {
    const text = errorCode(error) === 'unknown-asset' ? 'image.gone' : 'field.refused';
    const problems: Problems<Field> = Object.fromEntries(
      detailsOf(error)
        .filter(({ field }) => FIELDS.includes(field as Field))
        .map(({ field }) => [field, this.t(text)]),
    );
    this.goTo(problems);
    return problems;
  }

  /** Shows the language of the first problem, unless the one that shows has one, too. */
  private goTo(problems: Problems<Field>): void {
    const languages = FIELDS.filter((field) => problems[field]).map((field) => field.split('.')[1]);
    if (languages.length > 0 && !languages.includes(this.language())) {
      this.language.set(LANGUAGES.find((code) => code === languages[0]) ?? this.language());
    }
  }
}

function valuesOf(property: PropertyDto): GreetingForm {
  const texts = Object.fromEntries(
    TEXTS.map(({ field }) => [
      field,
      { de: property[field]['de'] ?? '', en: property[field]['en'] ?? '' },
    ]),
  ) as unknown as Texts;
  return {
    ...texts,
    brandPrimary: property.brandPrimary,
    brandPrimaryDeep: property.brandPrimaryDeep,
    brandSecondary: property.brandSecondary,
    defaultAppearance: property.defaultAppearance,
    logoAssetId: property.logoAssetId ?? null,
    artworkAssetId: property.artworkAssetId ?? null,
  };
}

/** The guest screen shows a text as one paragraph; a language without any stays out. */
function written(texts: Record<LanguageCode, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(texts)
      .map(([language, text]) => [language, text.replace(/\s*\n\s*/g, ' ').trim()])
      .filter(([, text]) => text),
  );
}
