import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject } from '@angular/core';
import { FormControl, NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import {
  ManagerModuleWeatherService,
  WeatherForecastStatusDto,
  WeatherModuleContentDto,
  WeatherStationDto,
  WeatherStationHitDto,
} from '@gxp/api-client';
import { firstValueFrom } from 'rxjs';

import {
  LoadProgress,
  LoadStateComponent,
  ModuleEdit,
  ModulePageComponent,
  ModuleSearch,
  ModuleSearchComponent,
  Problems,
  SearchProblem,
  coordinatesOf,
  errorCode,
  moduleTexts,
} from '../../core/modules/module-api';
import { WEATHER_TEXTS } from './weather.texts';

interface WeatherForm {
  station: WeatherStationDto | null;
  place: string;
}
type Field = keyof WeatherForm;

/** As the box takes it. */
const MAX_PLACE = 60;
/** How long guests see a forecast, by the guest app. */
const GOOD_FOR_MS = 48 * 60 * 60_000;

/** The station whose forecast guests see. */
@Component({
  selector: 'app-weather',
  imports: [LoadStateComponent, ModulePageComponent, ModuleSearchComponent, ReactiveFormsModule],
  templateUrl: './weather.component.html',
  styleUrl: './weather.component.css',
})
export class WeatherComponent {
  private readonly api = inject(ManagerModuleWeatherService);
  protected readonly t = moduleTexts(WEATHER_TEXTS);
  protected readonly maxPlace = MAX_PLACE;
  protected readonly nameOf = nameOf;

  protected readonly progress = new LoadProgress<WeatherForecastStatusDto>(
    () => this.api.getWeatherForecastStatus(),
    { everyMs: 3_000, forMs: 60_000 },
  );
  protected readonly search = new ModuleSearch<WeatherStationHitDto>((query) => this.find(query));

  protected readonly form = inject(NonNullableFormBuilder).group({
    station: new FormControl<WeatherStationDto | null>(null),
    place: '',
  });
  protected readonly edit = new ModuleEdit<WeatherModuleContentDto, WeatherForm, Field>({
    key: 'weather',
    form: this.form,
    fields: ['station', 'place'],
    read: () => this.api.getWeatherModuleContent('response'),
    write: (content, version) => this.api.updateWeatherModuleContent(content, version, 'response'),
    empty: {},
    valuesOf: ({ station, place }) => ({ station: station ?? null, place: place ?? '' }),
    contentOf: ({ station, place }) => (station ? { station, place: place.trim() } : {}),
    check: (values) => this.check(values),
    stored: ({ station }) => {
      if (station) {
        void this.progress.follow();
      }
    },
  });

  protected readonly station = computed(() => this.edit.state.values().station);
  /** The forecast is about what is stored, not about what somebody has just chosen. */
  protected readonly isStored = computed(
    () => this.station()?.id === this.edit.stored()?.content.station?.id,
  );
  protected readonly error = computed(() => {
    const code = this.progress.state()?.error;
    if (!code) {
      return undefined;
    }
    return this.t(code === 'download-failed' || code === 'station-unknown' ? code : 'failed');
  });
  protected readonly lines = computed(() => {
    const state = this.progress.state();
    if (!state || state.loading) {
      return [];
    }
    return [
      this.forecastLine(state.issuedAt),
      ...(state.checkedAt ? [this.t('checked', { time: this.edit.when(state.checkedAt) })] : []),
      ...(state.error ? [] : [this.t('again')]),
    ];
  });

  protected choose({ station }: WeatherStationHitDto): void {
    const { station: before, place } = this.form.getRawValue();
    this.form.controls.station.setValue(station);
    // somebody who wrote a name of their own keeps it
    if (!place.trim() || (before && place === nameOf(before))) {
      this.form.controls.place.setValue(nameOf(station));
    }
  }

  protected remove(): void {
    this.form.setValue({ station: null, place: '' });
  }

  private forecastLine(issuedAt: string | null | undefined): string {
    if (!issuedAt) {
      return this.t('none');
    }
    const until = new Date(Date.parse(issuedAt) + GOOD_FOR_MS);
    const time = this.edit.when(issuedAt);
    return this.edit.isPast(until)
      ? this.t('tooOld', { time })
      : this.t('issued', { time, until: this.edit.when(until) });
  }

  private async find(query: string): Promise<WeatherStationHitDto[]> {
    const near = coordinatesOf(query);
    try {
      return await firstValueFrom(
        near
          ? this.api.searchWeatherStations(undefined, near.lat, near.lon)
          : this.api.searchWeatherStations(query),
      );
    } catch (error) {
      throw error instanceof HttpErrorResponse &&
        errorCode(error) === 'weather-stations-unavailable'
        ? new SearchProblem(this.t('searchOffline'))
        : error;
    }
  }

  private check({ station, place }: WeatherForm): Problems<Field> {
    return {
      ...(!station && place.trim() && { station: this.t('stationMissing') }),
      ...(station && !place.trim() && { place: this.t('placeMissing') }),
    };
  }
}

/** The source writes `BAD REICHENHALL`; nobody should have to read it like that. */
function nameOf({ name }: WeatherStationDto): string {
  return name
    .toLowerCase()
    .replace(/(^|[^\p{L}])(\p{L})/gu, (_, before: string, letter: string) => {
      return before + letter.toUpperCase();
    });
}
