import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormControl, NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import {
  ManagerModuleSurroundingsService,
  SurroundingsMapPlaceDto,
  SurroundingsModuleContentDto,
  SurroundingsStateDto,
} from '@gxp/api-client';
import { NgIcon } from '@ng-icons/core';
import { firstValueFrom } from 'rxjs';

import {
  GuestTextFieldComponent,
  LanguageSwitchComponent,
  LoadProgress,
  ModuleEdit,
  ModulePageComponent,
  ModuleSearch,
  ModuleSearchComponent,
  PLACEHOLDERS,
  Problems,
  PropertyDto,
  SearchProblem,
  TextService,
  detailsOf,
  errorCode,
  incompleteLanguages,
  localized,
  textProblems,
  written,
} from '../../core/modules/module-api';
import { MapDataComponent } from './map-data.component';
import { Clashes, SurroundingsForm, merged } from './merge';
import {
  CATEGORIES,
  Category,
  Facts,
  MAX_PLACES,
  Place,
  adoptedPlace,
  contentOfPlaces,
  factsOf,
  hasBenefit,
  isSamePlace,
  mapFacts,
  newPlace,
  ownPlace,
  placeProblems,
} from './place';
import { PlaceEditorComponent } from './place-editor.component';
import { coordinatesIn, haveOneMap, metresBetween, positionOf, positionText } from './position';
import { PositionFieldComponent } from './position-field.component';
import { surroundingsWords } from './words';

type Field = 'position' | 'places' | 'signature.de' | 'signature.en';

/** As the box takes it. */
const MAX_SIGNATURE = 60;

interface Badge {
  readonly text: string;
  readonly kind?: 'accent' | 'warning';
}

interface Row {
  readonly key: string;
  readonly name: string;
  readonly category: string;
  readonly distance: string;
  readonly badges: readonly Badge[];
  /** What guests see of a place that the newest map data lack. */
  readonly gone?: string;
}

/** The places around the property that guests see, and the map data they come from. */
@Component({
  selector: 'app-surroundings',
  imports: [
    GuestTextFieldComponent,
    LanguageSwitchComponent,
    MapDataComponent,
    ModulePageComponent,
    ModuleSearchComponent,
    NgIcon,
    PlaceEditorComponent,
    PositionFieldComponent,
    ReactiveFormsModule,
  ],
  templateUrl: './surroundings.component.html',
  styleUrl: './surroundings.component.css',
})
export class SurroundingsComponent {
  private readonly api = inject(ManagerModuleSurroundingsService);
  private readonly texts = inject(TextService);
  private readonly words = surroundingsWords();
  protected readonly t = this.words.t;
  protected readonly categories = CATEGORIES;
  protected readonly placeholders = PLACEHOLDERS;
  protected readonly maxPlaces = MAX_PLACES;
  protected readonly maxSignature = MAX_SIGNATURE;

  /** The map alone is some 130 MB, the places can be several times that. */
  protected readonly progress = new LoadProgress<SurroundingsStateDto>(
    () => this.api.getSurroundingsState(),
    { everyMs: 5_000, forMs: 10 * 60_000 },
  );
  protected readonly searchCategory = signal<Category | undefined>(undefined);
  protected readonly search = new ModuleSearch<SurroundingsMapPlaceDto>(
    (query) => this.find(query),
    () => !!this.searchCategory(),
  );

  private readonly builder = inject(NonNullableFormBuilder);
  protected readonly form = this.builder.group({
    position: '',
    automatic: true,
    signature: this.builder.group({ de: '', en: '' }),
    places: new FormControl<Place[]>([], { nonNullable: true }),
  });
  /** What somebody else has changed as well, after loading that. */
  private readonly clashes = signal<Clashes | undefined>(undefined);
  protected readonly edit = new ModuleEdit<SurroundingsModuleContentDto, SurroundingsForm, Field>({
    key: 'surroundings',
    form: this.form,
    fields: ['position', 'places', 'signature.de', 'signature.en'],
    read: () => this.api.getSurroundingsModuleContent('response'),
    write: (content, version) =>
      this.api.updateSurroundingsModuleContent(content, version, 'response'),
    empty: {},
    valuesOf,
    contentOf: ({ position, automatic, signature, places }) => ({
      ...(position.trim() && { position: coordinatesIn(position)! }),
      signature: written(signature),
      ...contentOfPlaces(places),
      automaticUpdates: automatic,
    }),
    check: (values, property) => this.check(values, property),
    explain: (error) => this.explain(error),
    merge: (before, mine, theirs) => {
      const { form, clashes } = merged(before, mine, theirs);
      this.clashes.set(clashes);
      return form;
    },
    stored: (content) => this.stored(content),
    undone: () => this.clashes.set(undefined),
  });

  protected readonly values = this.edit.state.values;
  protected readonly position = computed(() => coordinatesIn(this.values().position));
  protected readonly storedPosition = computed(
    () => this.edit.stored()?.content.position ?? undefined,
  );
  protected readonly storedAutomatic = computed(
    () => this.edit.stored()?.content.automaticUpdates ?? true,
  );
  protected readonly hasStoredPosition = computed(() => {
    const [here, stored] = [this.position(), this.storedPosition()];
    return !!here && !!stored && here.lat === stored.lat && here.lon === stored.lon;
  });
  /** What saving the position that was entered brings about. */
  protected readonly consequences = computed((): string[] => {
    const [here, stored] = [this.position(), this.storedPosition()];
    const isAutomatic = this.values().automatic;
    if (!here) {
      return this.values().position.trim() ? [] : [this.t('noPosition')];
    }
    if (!stored) {
      return [this.t(isAutomatic ? 'firstLoad' : 'firstLoadManual')];
    }
    if (this.hasStoredPosition()) {
      return [];
    }
    return [
      this.t('moved', { distance: this.words.distance(metresBetween(stored, here)) }),
      this.t(haveOneMap(stored, here) ? 'movedNear' : isAutomatic ? 'movedFar' : 'movedFarManual'),
    ];
  });

  /** The part with the position is open while there is something to see to. */
  protected readonly isBaseOpen = signal(false);
  private readonly needsBase = computed(() => {
    const state = this.progress.state();
    return (
      (this.edit.stored() && !this.storedPosition()) ||
      !!this.edit.problem('position') ||
      !!this.progress.problem() ||
      (!!state && (state.loading || [state.map, state.places].some(needsLook)))
    );
  });
  protected readonly baseSummary = computed(() => {
    const at = this.storedPosition();
    return at && this.words.whereabouts(at);
  });

  /** Why there is nothing to search yet. */
  protected readonly searchBlock = computed(() => {
    const state = this.progress.state();
    if (!this.storedPosition()) {
      return this.t('searchNeedsPosition');
    }
    if (!state || state.places.loadedAt) {
      return undefined;
    }
    return this.t(state.loading ? 'searchNeedsPlaces' : 'searchWithoutPlaces');
  });

  /** What the map data say about places, by their ids: of the adopted ones and of what was found. */
  private readonly known = signal<ReadonlyMap<string, SurroundingsMapPlaceDto>>(new Map());
  protected readonly factsMissing = signal(false);

  private readonly storedPlaces = computed(() => {
    const { places } = valuesOf(this.edit.stored()?.content ?? {});
    return new Map(places.map((place) => [place.key, JSON.stringify(place)]));
  });
  protected readonly rows = computed(() => {
    const property = this.edit.property();
    return this.values()
      .places.map((place) => this.rowOf(place, property))
      .sort((one, other) => one.name.localeCompare(other.name, this.texts.language()));
  });
  protected readonly isFull = computed(() => this.values().places.length >= MAX_PLACES);
  protected readonly removedNames = computed(() => {
    const keys = new Set(this.values().places.map(({ key }) => key));
    const stored = valuesOf(this.edit.stored()?.content ?? {}).places;
    return stored
      .filter(({ key }) => !keys.has(key))
      .map((place) => this.nameOf(place))
      .join(', ');
  });
  protected readonly clashNames = computed(() => {
    const clashes = this.clashes();
    const ours = new Map(
      [...valuesOf(this.edit.stored()?.content ?? {}).places, ...this.values().places].map(
        (place) => [place.key, place],
      ),
    );
    return (
      clashes &&
      [
        ...(clashes.position ? [this.t('position')] : []),
        ...(clashes.signature ? [this.t('signature')] : []),
        // one that they deleted is in neither list once it is removed here, too
        ...clashes.places.flatMap((key) => {
          const place = ours.get(key);
          return place ? [this.nameOf(place)] : [];
        }),
      ].join(', ')
    );
  });
  protected readonly incomplete = computed(() =>
    incompleteLanguages([this.values().signature], this.edit.property()),
  );

  /** The place in the panel; one that is not in the list yet is new. */
  protected readonly editing = signal<Place | undefined>(undefined);
  protected readonly isNew = computed(
    () => !this.values().places.some(({ key }) => key === this.editing()?.key),
  );
  protected readonly editingFacts = computed(() => this.factsFor(this.editing()!));

  protected readonly when = (at: string | Date) => this.edit.when(at);
  protected readonly from = (seconds: number) => this.edit.in(seconds);

  constructor() {
    effect(() => {
      if (this.needsBase()) {
        this.isBaseOpen.set(true);
      }
    });
    // new map data can say something else about the adopted places
    let last: string | null | undefined;
    effect(() => {
      const loadedAt = this.progress.state()?.places.loadedAt;
      if (last !== undefined && loadedAt !== undefined && loadedAt !== last) {
        untracked(() => void this.loadFacts());
      }
      last = loadedAt ?? (this.progress.state() ? null : undefined);
    });
  }

  protected chooseCategory(category: string): void {
    this.searchCategory.set(CATEGORIES.find((known) => known === category));
  }

  /** What a hit says below its name. */
  protected lineOf(hit: SurroundingsMapPlaceDto): string {
    const { category, at, address } = mapFacts(hit);
    return this.joined(category, at, address);
  }

  protected addedAs(hit: SurroundingsMapPlaceDto): 'added' | 'addedUnsaved' | undefined {
    const place = this.values().places.find(({ key }) => {
      const known = this.known().get(key);
      return key === hit.place || (!!known && isSamePlace(known, hit));
    });
    return place && (this.storedPlaces().has(place.key) ? 'added' : 'addedUnsaved');
  }

  protected adopt(hit: SurroundingsMapPlaceDto): void {
    this.known.update((known) => new Map(known).set(hit.place, hit));
    this.setPlaces([...this.values().places, adoptedPlace({ place: hit.place })]);
  }

  protected openNew(): void {
    this.editing.set(newPlace());
  }

  protected open(key: string): void {
    this.editing.set(this.values().places.find((place) => place.key === key));
  }

  protected take(place: Place): void {
    const { places } = this.values();
    this.setPlaces(
      this.isNew()
        ? [...places, place]
        : places.map((other) => (other.key === place.key ? place : other)),
    );
    this.editing.set(undefined);
  }

  protected remove(): void {
    this.setPlaces(this.values().places.filter(({ key }) => key !== this.editing()!.key));
    this.editing.set(undefined);
  }

  protected async loadFacts(): Promise<void> {
    this.factsMissing.set(false);
    try {
      const adopted = await firstValueFrom(this.api.getAdoptedSurroundingsPlaces());
      this.known.update(
        (known) => new Map([...known, ...adopted.map((place) => [place.place, place] as const)]),
      );
    } catch {
      this.factsMissing.set(true);
    }
  }

  private setPlaces(places: Place[]): void {
    this.form.controls.places.setValue(places);
  }

  private stored({ position, adoptedPlaces }: SurroundingsModuleContentDto): void {
    this.clashes.set(undefined);
    if (adoptedPlaces?.length) {
      void this.loadFacts();
    }
    if (position) {
      void this.progress.follow();
    }
  }

  private factsFor(place: Place): Facts | undefined {
    return factsOf(place, this.known().get(place.key));
  }

  private nameOf(place: Place): string {
    const facts = this.factsFor(place);
    return (
      facts?.name ||
      (facts || this.factsMissing()
        ? this.t('unknownPlace', { place: place.key })
        : this.t('factsLoading'))
    );
  }

  private joined(
    category: Category | undefined,
    at: Facts['at'],
    address: string | undefined,
  ): string {
    return [category && this.t(category), this.distanceTo(at), address]
      .filter((part) => part)
      .join(' · ');
  }

  private distanceTo(at: Facts['at']): string {
    const base = this.position() ?? this.storedPosition();
    return at && base ? this.words.distance(metresBetween(base, at)) : '';
  }

  private rowOf(place: Place, property: PropertyDto): Row {
    const facts = this.factsFor(place);
    const problems = placeProblems(place, property, this.t, this.texts.t);
    const badges: Badge[] = [
      ...(this.storedPlaces().get(place.key) === JSON.stringify(place)
        ? []
        : [{ text: this.t('unsaved'), kind: 'warning' as const }]),
      ...(Object.keys(problems).length > 0
        ? [{ text: this.t('incomplete'), kind: 'warning' as const }]
        : []),
      ...(facts?.gone ? [{ text: this.t('gone'), kind: 'warning' as const }] : []),
      ...(place.recommended ? [{ text: this.t('recommended'), kind: 'accent' as const }] : []),
      ...(place.own ? [{ text: this.t('own') }] : []),
      ...(place.partner ? [{ text: this.t('partner') }] : []),
      ...this.benefitOf(place, property),
    ];
    return {
      key: place.key,
      name: this.nameOf(place),
      category: facts?.category ? this.t(facts.category) : '',
      distance: this.distanceTo(facts?.at),
      badges,
      ...(facts?.gone && { gone: this.t(facts.name ? 'goneSeen' : 'goneUnseen') }),
    };
  }

  private benefitOf(place: Place, { mainLanguage }: PropertyDto): Badge[] {
    const { offer, lastDay } = place;
    if (!hasBenefit(place)) {
      return [];
    }
    if (!lastDay) {
      return [{ text: offer[mainLanguage], kind: 'accent' }];
    }
    const day = this.edit.whenDay(lastDay);
    return lastDay < this.edit.today()
      ? [{ text: this.t('benefitOver', { day }), kind: 'warning' }]
      : [{ text: this.t('benefitUntil', { offer: offer[mainLanguage], day }), kind: 'accent' }];
  }

  private check(
    { position, signature, places }: SurroundingsForm,
    property: PropertyDto,
  ): Problems<Field> {
    const { mainLanguage } = property;
    const rules = { mainLanguage, placeholders: PLACEHOLDERS, max: MAX_SIGNATURE, optional: true };
    const wrong = places.filter(
      (place) => Object.keys(placeProblems(place, property, this.t, this.texts.t)).length > 0,
    );
    const read = positionOf(position);
    return {
      ...(typeof read === 'string' && read !== 'none' && { position: this.t(read) }),
      ...(places.length > MAX_PLACES
        ? { places: this.t('tooMany', { count: places.length, max: MAX_PLACES }) }
        : wrong.length > 0 && {
            places: this.t('placesWrong', { places: this.namesOf(wrong) }),
          }),
      ...textProblems('signature', signature, rules, this.texts.t),
    };
  }

  /** An image somebody has deleted before the place that shows it was saved. */
  private explain(error: HttpErrorResponse): Problems<Field> | undefined {
    if (errorCode(error) !== 'unknown-asset') {
      return undefined;
    }
    const gone = detailsOf(error).map(({ reference }) => Number(reference));
    const places = this.values().places.filter(({ images }) =>
      images.some((id) => gone.includes(id)),
    );
    return places.length > 0
      ? { places: this.t('imageGone', { places: this.namesOf(places) }) }
      : undefined;
  }

  private namesOf(places: readonly Place[]): string {
    return places.map((place) => this.nameOf(place)).join(', ');
  }

  private async find(query: string): Promise<SurroundingsMapPlaceDto[]> {
    try {
      return await firstValueFrom(
        this.api.searchSurroundingsPlaces(query || undefined, this.searchCategory()),
      );
    } catch (error) {
      throw error instanceof HttpErrorResponse && errorCode(error) === 'surroundings-places-missing'
        ? new SearchProblem(this.t('searchWithoutPlaces'))
        : error;
    }
  }
}

function needsLook({ state, matchesPosition }: SurroundingsStateDto['map']): boolean {
  return state === 'failed' || (state !== 'source-not-configured' && !matchesPosition);
}

function valuesOf({
  position,
  automaticUpdates,
  signature,
  adoptedPlaces,
  ownPlaces,
}: SurroundingsModuleContentDto): SurroundingsForm {
  return {
    position: position ? positionText(position) : '',
    automatic: automaticUpdates ?? true,
    signature: localized(signature),
    places: [...(adoptedPlaces ?? []).map(adoptedPlace), ...(ownPlaces ?? []).map(ownPlace)],
  };
}
