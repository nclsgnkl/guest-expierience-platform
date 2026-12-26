import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormControl, NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import {
  ManagerModuleTransitService,
  TransitModuleContentDto,
  TransitStopDto,
  TransitTimetableStatusDto,
} from '@gxp/api-client';
import { firstValueFrom } from 'rxjs';

import {
  ArrangeItem,
  ArrangeListComponent,
  ArrangeNote,
  LoadProgress,
  LoadStateComponent,
  ModuleEdit,
  ModulePageComponent,
  ModuleSearch,
  ModuleSearchComponent,
  SearchProblem,
  errorCode,
  moduleTexts,
} from '../../core/modules/module-api';
import { isSame, keyOf } from './stops';
import { TRANSIT_TEXTS } from './transit.texts';

interface TransitForm {
  region: string;
  stops: TransitStopDto[];
}
type Field = keyof TransitForm;

/** As the box takes them. */
const MAX_STOPS = 8;
const MAX_REGION = 100;

/** The stops whose departures guests see. */
@Component({
  selector: 'app-transit',
  imports: [
    ArrangeListComponent,
    LoadStateComponent,
    ModulePageComponent,
    ModuleSearchComponent,
    ReactiveFormsModule,
  ],
  templateUrl: './transit.component.html',
  styleUrl: './transit.component.css',
})
export class TransitComponent {
  private readonly api = inject(ManagerModuleTransitService);
  protected readonly t = moduleTexts(TRANSIT_TEXTS);
  protected readonly maxStops = MAX_STOPS;
  protected readonly maxRegion = MAX_REGION;

  protected readonly progress = new LoadProgress<TransitTimetableStatusDto>(
    () => this.api.getTransitTimetableStatus(),
    { everyMs: 5_000, forMs: 5 * 60_000 },
  );
  protected readonly search = new ModuleSearch<TransitStopDto>((query) => this.find(query));
  /** The search waits for the timetable. */
  protected readonly waiting = signal(false);
  /** The town of the last search, from which the hits say how far they are. */
  protected readonly searchedRegion = signal('');

  protected readonly form = inject(NonNullableFormBuilder).group({
    region: '',
    stops: new FormControl<TransitStopDto[]>([], { nonNullable: true }),
  });
  protected readonly edit = new ModuleEdit<TransitModuleContentDto, TransitForm, Field>({
    key: 'transit',
    form: this.form,
    fields: ['region', 'stops'],
    read: () => this.api.getTransitModuleContent('response'),
    write: (content, version) => this.api.updateTransitModuleContent(content, version, 'response'),
    empty: {},
    valuesOf: ({ region, stops }) => ({ region: region ?? '', stops: stops ?? [] }),
    contentOf: ({ region, stops }) => ({
      ...(region.trim() ? { region: region.trim() } : {}),
      stops,
    }),
    stored: ({ stops }) => {
      if (stops?.length) {
        void this.progress.follow();
      }
    },
  });

  protected readonly stops = computed(() => this.edit.state.values().stops);
  private readonly storedStops = computed(() => this.edit.stored()?.content.stops ?? []);
  protected readonly items = computed(() =>
    this.stops().map((stop, index): ArrangeItem => ({
      key: keyOf(stop),
      name: stop.name,
      movable: true,
      removable: true,
      notes: this.notesOf(stop, index),
    })),
  );

  /** The timetable is about the stops that are stored. */
  protected readonly hasTimetable = computed(() => this.storedStops().length > 0);
  protected readonly error = computed(() => {
    const code = this.progress.state()?.error;
    if (!code) {
      return undefined;
    }
    return this.t(
      code === 'download-failed' || code === 'insufficient-space' || code === 'stop-missing'
        ? code
        : 'failed',
    );
  });
  /** The box would load again only for stops that it has not looked for yet. */
  protected readonly canRetry = computed(() => {
    const state = this.progress.state();
    return (
      !!state?.error &&
      !state.loading &&
      state.error !== 'stop-missing' &&
      state.stopsWithoutData.length > 0 &&
      !this.edit.state.changed()
    );
  });
  protected readonly lines = computed(() => {
    const state = this.progress.state();
    if (!state || (state.loading && !state.builtAt)) {
      return [];
    }
    const { builtAt, validUntil, checkedAt } = state;
    return [
      builtAt && validUntil
        ? this.t('built', { time: this.edit.when(builtAt), until: this.edit.when(validUntil) })
        : this.t('noTimetable'),
      ...(checkedAt ? [this.t('checked', { time: this.edit.when(checkedAt) })] : []),
      ...(builtAt && !state.loading ? [this.t('nightly')] : []),
    ];
  });

  protected isAdded(hit: TransitStopDto): boolean {
    return this.stops().some((stop) => isSame(stop, hit));
  }

  protected add(hit: TransitStopDto): void {
    this.form.controls.stops.setValue([...this.stops(), hit]);
  }

  protected remove(key: string): void {
    this.form.controls.stops.setValue(this.stops().filter((stop) => keyOf(stop) !== key));
  }

  protected arrange(keys: readonly string[]): void {
    this.form.controls.stops.setValue(
      keys.map((key) => this.stops().find((stop) => keyOf(stop) === key)!),
    );
  }

  private notesOf(stop: TransitStopDto, index: number): ArrangeNote[] {
    const state = this.progress.state();
    const isStored = this.storedStops().some((stored) => keyOf(stored) === keyOf(stop));
    const hasNamesake = this.stops().some((other) => other !== stop && other.name === stop.name);
    return [
      ...(index === 0 && this.stops().length > 1 ? [{ text: this.t('first') }] : []),
      ...(hasNamesake && stop.area ? [{ text: this.t('area', { area: stop.area }) }] : []),
      ...(isStored ? [] : [{ text: this.t('afterSaving') }]),
      // without any timetable it is said once, below
      ...(isStored && state?.builtAt && !state.loading && state.stopsWithoutData.includes(stop.name)
        ? [{ text: this.t('withoutData'), warning: true }]
        : []),
    ];
  }

  private async find(query: string): Promise<TransitStopDto[]> {
    const region = this.form.getRawValue().region.trim();
    this.searchedRegion.set(region);
    const ask = () => firstValueFrom(this.api.searchTransitStops(query, region || undefined));
    try {
      return await ask();
    } catch (error) {
      if (!(
        error instanceof HttpErrorResponse && errorCode(error) === 'transit-timetable-loading'
      )) {
        throw error;
      }
    }
    this.waiting.set(true);
    try {
      const ended = await this.progress.follow();
      if (!ended) {
        throw new SearchProblem(this.t('later'));
      }
      const code = this.progress.state()!.error;
      if (code) {
        throw new SearchProblem(
          code === 'download-failed' ? this.t('searchOffline') : this.error()!,
        );
      }
      return await ask();
    } finally {
      this.waiting.set(false);
    }
  }
}
