import { Component, DestroyRef, computed, inject, input, signal } from '@angular/core';

import { LoadingSpinnerComponent, spinning } from '../../core/modules/loading-spinner.component';
import { LIVE_WAITING, type LiveState } from '../../core/modules/module-api';
import {
  age,
  boxTime,
  conditionName,
  currentHour,
  days,
  degrees,
  hint,
  hintText,
  isNight,
  localTime,
  steps,
  type Forecast,
} from './forecast';
import { WeatherPictureComponent } from './weather-picture.component';
import type { WeatherScreen } from './weather.definition';

const TICK_MS = 10_000;

/** From here on, as "−15°", the degree sign would run into the picture. */
const LONG_TEMPERATURE = 4;

/** Now and the next hours (`docs/design/screens-inhouse/weather.md` -> Widget). */
@Component({
  selector: 'app-weather-widget',
  imports: [LoadingSpinnerComponent, WeatherPictureComponent],
  templateUrl: './weather-widget.component.html',
  styleUrl: './weather-widget.component.css',
})
export class WeatherWidgetComponent {
  readonly content = input.required<WeatherScreen>();
  readonly live = input<LiveState>(LIVE_WAITING);

  private readonly tick = signal(0);

  /** `WEATHER_LIVE` parsed it. */
  private readonly forecast = computed(() => this.live().data as Forecast | null);

  private readonly now = computed(() => {
    this.tick();
    const forecast = this.forecast();
    const { receivedAt } = this.live();
    return forecast && receivedAt !== null ? boxTime(forecast, receivedAt, Date.now()) : Date.now();
  });

  private readonly state = computed<'ready' | 'loading' | 'unavailable'>(() => {
    const { receivedAt, failed, offline } = this.live();
    const forecast = this.forecast();
    if (forecast?.hours) {
      return age(forecast, this.now()) === 'expired' ? 'unavailable' : 'ready';
    }
    if (failed || offline) {
      return 'unavailable';
    }
    return forecast?.loading || receivedAt === null ? 'loading' : 'unavailable';
  });

  private readonly waiting = spinning(() => this.state() === 'loading');

  protected readonly view = computed(() => (this.waiting() ? 'loading' : this.state()));

  protected readonly current = computed(() => {
    const forecast = this.forecast()!;
    const { texts } = this.content();
    const now = this.now();
    const hour = currentHour(forecast, now);
    const condition = hour?.condition ?? null;
    const night = isNight(forecast, now);
    const temperature = degrees(hour?.temperature ?? null);
    return {
      temperature,
      long: temperature.length >= LONG_TEMPERATURE,
      condition,
      night,
      name: condition && conditionName(condition, night, texts),
    };
  });

  /** Only a change: that it goes on as it is, the condition above already says. */
  protected readonly hint = computed(() => {
    const forecast = this.forecast()!;
    const next = hint(forecast, this.now());
    return next?.kind === 'starts' || next?.kind === 'ends'
      ? hintText(next, forecast.timeZone, this.content().texts)
      : null;
  });

  /** Highest and lowest of today, without what is not known. */
  protected readonly range = computed(() => {
    const { texts } = this.content();
    const { high, low } = days(this.forecast()!, this.now())[0]!;
    return [
      ...(high === null ? [] : [texts.high.replace('{temperature}', degrees(high))]),
      ...(low === null ? [] : [texts.low.replace('{temperature}', degrees(low))]),
    ];
  });

  protected readonly steps = computed(() => {
    const forecast = this.forecast()!;
    const { texts } = this.content();
    const local = localTime(forecast.timeZone);
    return steps(forecast, this.now()).map(({ time, temperature, condition, night }) => ({
      time: local.clock(time),
      temperature: degrees(temperature),
      condition,
      night,
      name: condition && conditionName(condition, night, texts),
    }));
  });

  protected readonly source = computed(() => {
    const forecast = this.forecast()!;
    const { texts } = this.content();
    if (forecast.issuedAt === null || age(forecast, this.now()) !== 'old') {
      return texts.source;
    }
    const { issuedAt, timeZone } = forecast;
    const weekday = new Intl.DateTimeFormat(texts.locale, { weekday: 'short', timeZone });
    return texts.sourceIssued
      .replace('{weekday}', weekday.format(issuedAt))
      .replace('{time}', localTime(timeZone).clock(issuedAt));
  });

  constructor() {
    const timer = setInterval(() => this.tick.update((ticks) => ticks + 1), TICK_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }
}
