import type { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import type {
  AppearanceMode,
  AppearanceOptionDto,
  LanguageCode,
  LanguageOptionDto,
  PropertyDto,
} from '@gxp/api-client';

import { missingTexts } from '../core/guest-texts/greeting-texts';
import { PropertyEdit } from '../core/house/property-edit';
import { APPEARANCE_TEXTS, LANGUAGE_TEXTS } from '../core/house/start-choices';
import { TextKey, TextService } from '../core/i18n/text.service';
import { ImageListComponent } from '../core/images/image-list.component';
import { FormAlertsComponent } from '../core/page/form-alerts.component';
import { FormState, Problems, detailsOf } from '../core/page/form-state';
import { SaveBarComponent } from '../core/page/save-bar.component';
import { DeviatingRoomsComponent } from '../core/rooms/deviating-rooms.component';
import { clockTyped } from '../core/time/typed';
import { PreviewButtonComponent } from '../preview/preview-button.component';
import { zoneGroups } from './zones';

interface PropertyForm {
  name: string;
  timezone: string;
  arrival: string;
  departure: string;
  mainLanguage: LanguageCode;
  /** The main language counts as offered, whatever this says. */
  languages: Record<LanguageCode, boolean>;
  appearances: Record<AppearanceMode, boolean>;
}

type Field = keyof PropertyForm;

/** The fields of the box's errors that are named differently here. */
const FIELDS: Record<string, Field> = {
  name: 'name',
  timezone: 'timezone',
  defaultCheckInTime: 'arrival',
  defaultCheckOutTime: 'departure',
  mainLanguage: 'mainLanguage',
  languages: 'languages',
  appearances: 'appearances',
  defaultAppearance: 'appearances',
};

/** How the guest screen names and draws the choices, in its order. */
const LANGUAGES: readonly LanguageOptionDto[] = [
  { code: 'de', shortLabel: 'DE', label: 'Deutsch', locale: 'de-DE' },
  { code: 'en', shortLabel: 'EN', label: 'English', locale: 'en-GB' },
];
const APPEARANCES: readonly AppearanceOptionDto[] = [
  { mode: 'light', icon: 'phosphorSun' },
  { mode: 'dark', icon: 'phosphorMoon' },
  { mode: 'system', icon: 'phosphorCircleHalf' },
];

/** The property itself: its name, its clock and what guests can choose. Below it all images. */
@Component({
  selector: 'app-property',
  imports: [
    DeviatingRoomsComponent,
    FormAlertsComponent,
    ImageListComponent,
    PreviewButtonComponent,
    ReactiveFormsModule,
    RouterLink,
    SaveBarComponent,
  ],
  templateUrl: './property.component.html',
  styleUrl: './property.component.css',
})
export class PropertyComponent {
  private readonly builder = inject(NonNullableFormBuilder);
  protected readonly t = inject(TextService).t;

  protected readonly times: readonly { name: 'arrival' | 'departure'; label: TextKey }[] = [
    { name: 'arrival', label: 'property.arrival' },
    { name: 'departure', label: 'property.departure' },
  ];
  protected readonly languages = LANGUAGES.map(({ code }) => ({
    code,
    label: LANGUAGE_TEXTS[code],
  }));
  protected readonly appearances = APPEARANCES.map(({ mode }) => ({
    mode,
    label: APPEARANCE_TEXTS[mode],
  }));

  protected readonly form = this.builder.group({
    name: '',
    timezone: '',
    arrival: '',
    departure: '',
    mainLanguage: 'de' as LanguageCode,
    languages: this.builder.group({ de: true, en: true }),
    appearances: this.builder.group({ light: true, dark: true, system: true }),
  });
  protected readonly state = new FormState<PropertyForm, Field>(this.form, {
    name: 'property',
    fields: [
      'name',
      'timezone',
      'mainLanguage',
      'languages',
      'appearances',
      'arrival',
      'departure',
    ],
    explain: (error) => this.explain(error),
  });
  protected readonly edit = new PropertyEdit(this.state, valuesOf);

  protected readonly zones = computed(() => zoneGroups(this.edit.stored()!.property.timezone));
  protected readonly zoneChanged = computed(
    () => this.state.values().timezone !== this.edit.stored()!.property.timezone,
  );

  /** Why the chosen main language cannot be it yet. */
  protected readonly mainProblem = computed(() => {
    const { mainLanguage } = this.state.values();
    const missing = missingTexts(this.edit.stored()!.property, mainLanguage);
    return missing.length > 0
      ? this.t('property.mainMissing', {
          language: this.t(LANGUAGE_TEXTS[mainLanguage]),
          texts: missing.map(({ longLabel }) => this.t(longLabel)).join(', '),
        })
      : undefined;
  });
  /** A language that guests can choose besides, but whose texts are not complete. */
  protected readonly incomplete = computed(() => {
    const { mainLanguage } = this.state.values();
    const { property } = this.edit.stored()!;
    return this.languages.find(
      ({ code }) =>
        code !== mainLanguage &&
        this.state.values().languages[code] &&
        missingTexts(property, code).length > 0,
    );
  });
  /** What screens start with once the present start is not offered any more. */
  protected readonly newStart = computed(() => {
    const { defaultAppearance } = this.edit.stored()!.property;
    const chosen = this.chosenAppearances();
    return chosen.length === 0 || chosen.includes(defaultAppearance) ? undefined : chosen[0]!;
  });
  protected readonly newStartText = computed(() => {
    const start = this.newStart();
    return start && this.t('property.newStart', { value: this.t(APPEARANCE_TEXTS[start]) });
  });

  private chosenAppearances(): AppearanceMode[] {
    const { appearances } = this.state.values();
    return APPEARANCES.map(({ mode }) => mode).filter((mode) => appearances[mode]);
  }

  /** Writes a typed time out in full. */
  protected complete(field: 'arrival' | 'departure'): void {
    const control = this.form.controls[field];
    const clock = clockTyped(control.value);
    if (clock && clock !== control.value) {
      control.setValue(clock);
    }
  }

  protected async save(): Promise<void> {
    this.complete('arrival');
    this.complete('departure');
    if (!this.state.changed()) {
      return;
    }
    const form = this.form.getRawValue();
    const problems: Problems<Field> = {
      ...(!form.name.trim() && { name: this.t('room.nameMissing') }),
      ...(this.mainProblem() && { mainLanguage: this.mainProblem() }),
      ...(this.chosenAppearances().length === 0 && {
        appearances: this.t('property.appearanceMissing'),
      }),
      ...(!clockTyped(form.arrival) && { arrival: this.t('stay.timeWrong') }),
      ...(!clockTyped(form.departure) && { departure: this.t('stay.timeWrong') }),
    };
    if (Object.keys(problems).length > 0) {
      this.state.show(problems);
      return;
    }
    const { property } = this.edit.stored()!;
    await this.edit.save({
      name: form.name.trim(),
      timezone: form.timezone,
      mainLanguage: form.mainLanguage,
      languages: offered(
        LANGUAGES,
        property.languages,
        ({ code }) => code,
        (code) => code === form.mainLanguage || form.languages[code],
      ),
      appearances: offered(
        APPEARANCES,
        property.appearances,
        ({ mode }) => mode,
        (mode) => form.appearances[mode],
      ),
      defaultAppearance: this.newStart() ?? property.defaultAppearance,
      defaultCheckInTime: form.arrival,
      defaultCheckOutTime: form.departure,
    });
  }

  private explain(error: HttpErrorResponse): Problems<Field> {
    return Object.fromEntries(
      detailsOf(error)
        .map(({ field }) => FIELDS[field ?? ''])
        .filter((field) => field)
        .map((field) => [field, this.t('field.refused')]),
    );
  }
}

function valuesOf(property: PropertyDto): PropertyForm {
  const languages = property.languages.map(({ code }) => code);
  const modes = property.appearances.map(({ mode }) => mode);
  return {
    name: property.name,
    timezone: property.timezone,
    arrival: property.defaultCheckInTime!,
    departure: property.defaultCheckOutTime!,
    mainLanguage: property.mainLanguage,
    languages: { de: languages.includes('de'), en: languages.includes('en') },
    appearances: {
      light: modes.includes('light'),
      dark: modes.includes('dark'),
      system: modes.includes('system'),
    },
  };
}

/** The chosen ones as the box has them; one that is new takes its usual place among them. */
function offered<Option, Key>(
  all: readonly Option[],
  stored: Option[],
  keyOf: (option: Option) => Key,
  isChosen: (key: Key) => boolean,
): Option[] {
  const kept = stored.filter((option) => isChosen(keyOf(option)));
  const isNew = all.some(
    (option) => isChosen(keyOf(option)) && !kept.some((other) => keyOf(other) === keyOf(option)),
  );
  return isNew
    ? all
        .filter((option) => isChosen(keyOf(option)))
        .map((option) => kept.find((other) => keyOf(other) === keyOf(option)) ?? option)
    : kept;
}
