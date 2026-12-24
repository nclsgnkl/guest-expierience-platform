import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input, linkedSignal, signal } from '@angular/core';

import { LoadingSpinnerComponent } from '../../core/modules/loading-spinner.component';
import { LIVE_WAITING, type LiveNarrow, type LiveState } from '../../core/modules/module-api';
import { course } from './course';
import {
  conditionName,
  currentHour,
  days,
  degrees,
  hint,
  hintText,
  isNight,
  localTime,
  nextSunEvent,
  percent,
  risk,
  timeInText,
  type Day,
} from './forecast';
import { hasLight } from './pictures';
import { WeatherPictureComponent } from './weather-picture.component';
import { weatherState } from './weather-state';
import type { WeatherScreen } from './weather.definition';

/** In km/h. */
const NAMED_GUST = 40;

/** The clock alone, which changes nothing of the course, must not end a movement. */
const SAME_CONTENT = {
  equal: (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other),
};

/** Now, seven days and the course of one (`docs/design/screens-inhouse/weather.md` -> Section). */
@Component({
  selector: 'app-weather-module',
  imports: [LoadingSpinnerComponent, NgTemplateOutlet, WeatherPictureComponent],
  templateUrl: './weather-module.component.html',
  styleUrl: './weather-module.component.css',
})
export class WeatherModuleComponent {
  readonly content = input.required<WeatherScreen>();
  readonly live = input<LiveState>(LIVE_WAITING);
  /** Not used: every day is in the basic view. */
  readonly narrow = input<LiveNarrow>(() => undefined);

  private readonly state = weatherState(this.live);
  private readonly now = this.state.now;
  protected readonly view = this.state.view;

  /** Only read while there is one. */
  private readonly forecast = computed(() => this.state.forecast()!);
  private readonly texts = computed(() => this.content().texts);
  private readonly local = computed(() => localTime(this.forecast().timeZone));

  /** The date of the day the guest chose. */
  protected readonly chosen = signal<string | null>(null);

  private readonly days = computed(() => days(this.forecast(), this.now()));

  /** Today once the chosen day is over. */
  protected readonly selected = computed(() =>
    Math.max(
      0,
      this.days().findIndex(({ date }) => date === this.chosen()),
    ),
  );

  protected readonly current = computed(() => {
    const forecast = this.forecast();
    const texts = this.texts();
    const now = this.now();
    const hour = currentHour(forecast, now);
    const condition = hour?.condition ?? null;
    const night = isNight(forecast, now);
    const next = hint(forecast, now);
    return {
      temperature: degrees(hour?.temperature ?? null),
      condition,
      night,
      name: condition && conditionName(condition, night, texts),
      hint: next && hintText(next, forecast.timeZone, texts),
    };
  });

  protected readonly facts = computed(() => {
    const forecast = this.forecast();
    const texts = this.texts();
    const now = this.now();
    const { high, low, precipitation } = this.days()[0]!;
    const { wind = null, gust = null } = currentHour(forecast, now) ?? {};
    const sun = nextSunEvent(forecast, now);
    return [
      {
        name: texts.range,
        value: high === null || low === null ? '–' : `${degrees(high)} / ${degrees(low)}`,
      },
      { name: texts.wind, value: this.wind(wind, gust) },
      { name: texts.precipitationToday, value: percent(precipitation, texts) },
      ...(sun
        ? [{ name: texts[sun.kind], value: timeInText(sun.time, forecast.timeZone, texts) }]
        : []),
    ];
  });

  protected readonly rows = computed(() => {
    const texts = this.texts();
    const days = this.days();
    const highest = Math.max(...days.map(({ high }) => high ?? -Infinity));
    const lowest = Math.min(...days.map(({ low }) => low ?? Infinity));
    const share = (part: number) => (part / (highest - lowest || 1)) * 100;
    return days.map(({ date, condition, precipitation, high, low }, i) => {
      const name = i === 0 ? texts.today : this.dayName(date, { weekday: 'long' });
      const chance = risk(precipitation, texts);
      const range =
        high === null || low === null
          ? null
          : {
              low: degrees(low),
              high: degrees(high),
              from: share(low - lowest),
              to: share(highest - high),
            };
      return {
        date,
        name,
        condition,
        chance,
        range,
        label: [
          name,
          ...(condition ? [texts[condition]] : []),
          ...(chance ? [texts.precipitation.replace('{n}', chance)] : []),
          ...(range
            ? [
                texts.low.replace('{temperature}', range.low),
                texts.high.replace('{temperature}', range.high),
              ]
            : []),
        ].join(', '),
      };
    });
  });

  protected readonly course = computed(() => {
    const texts = this.texts();
    const local = this.local();
    const day = this.days()[this.selected()]!;
    const today = this.selected() === 0;
    const { columns, curve, places } = course(this.forecast(), this.now(), today ? null : day.date);
    return {
      chosen: this.chosen(),
      places,
      percent: texts.percent.replace('{n}', ''),
      title: today
        ? texts.next24Hours
        : this.dayName(day.date, { weekday: 'long', day: 'numeric', month: 'long' }),
      summary: (today ? `${texts.today}: ` : '') + this.summary(day),
      curve,
      columns: columns.map(({ time, temperature, top, condition, precipitation, night }, i) => {
        const now = today && i === 0;
        const date = local.date(time);
        const newDay = i > 0 && date !== local.date(columns[i - 1]!.time);
        return {
          time: now
            ? texts.now
            : newDay
              ? this.dayName(date, { weekday: 'short' })
              : local.clock(time),
          marked: now || newDay,
          temperature: degrees(temperature),
          degrees: temperature === null ? null : Math.round(temperature),
          top,
          symbol: condition && condition + (night && hasLight(condition) ? '-night' : ''),
          condition,
          night,
          name: condition && conditionName(condition, night, texts),
          precipitation,
          chance: risk(precipitation, texts),
        };
      }),
    };
  }, SAME_CONTENT);

  /** Another day moves into place, new data and a curve with other points do not. */
  protected readonly moves = linkedSignal<ReturnType<typeof this.course>, boolean>({
    source: this.course,
    computation: (course, before) =>
      !!before && before.source.chosen !== course.chosen && before.source.places === course.places,
  });

  protected readonly sources = computed(() => {
    const issued = this.forecast().issuedAt!;
    const texts = this.texts();
    const date = this.local().date(issued);
    const today = date === this.local().date(this.now());
    return texts.sources
      .replace('{day}', today ? texts.todayInline : this.dayName(date, { weekday: 'long' }))
      .replace('{time}', this.local().clock(issued));
  });

  private wind(speed: number | null, gust: number | null): string {
    const texts = this.texts();
    if (speed === null) {
      return '–';
    }
    const strong = gust !== null && Math.round(gust) >= NAMED_GUST;
    return (strong ? texts.windWithGusts : texts.windSpeed)
      .replace('{n}', String(Math.round(speed)))
      .replace('{gust}', String(Math.round(gust ?? 0)));
  }

  /** What is known of the day in a line. */
  private summary({ condition, wind, sunrise, sunset }: Day): string {
    const texts = this.texts();
    const local = this.local();
    const parts = [
      ...(condition ? [texts[condition]] : []),
      ...(wind === null ? [] : [texts.windUpTo.replace('{n}', String(Math.round(wind)))]),
      ...(sunrise === null || sunset === null
        ? []
        : [
            texts.sunFromTo
              .replace('{from}', local.clock(sunrise))
              .replace('{to}', local.clock(sunset)),
          ]),
    ];
    return parts.length > 0 ? parts.join(' · ') : '–';
  }

  private dayName(date: string, parts: Intl.DateTimeFormatOptions): string {
    return new Intl.DateTimeFormat(this.texts().locale, { ...parts, timeZone: 'UTC' }).format(
      Date.parse(date),
    );
  }
}
