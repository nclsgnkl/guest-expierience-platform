import { Component, computed, input } from '@angular/core';

import { LoadingSpinnerComponent } from '../../core/modules/loading-spinner.component';
import { LIVE_WAITING, type LiveState } from '../../core/modules/module-api';
import {
  age,
  conditionName,
  currentHour,
  days,
  degrees,
  hint,
  hintText,
  isNight,
  localTime,
  steps,
} from './forecast';
import { WeatherPictureComponent } from './weather-picture.component';
import { weatherState } from './weather-state';
import type { WeatherScreen } from './weather.definition';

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

  private readonly state = weatherState(this.live);
  private readonly forecast = this.state.forecast;
  private readonly now = this.state.now;
  protected readonly view = this.state.view;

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
}
