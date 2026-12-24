import { Component, input } from '@angular/core';

import { LIVE_WAITING, type LiveNarrow, type LiveState } from '../../core/modules/module-api';
import type { WeatherScreen } from './weather.definition';

/** The section "Wetter" (`docs/design/screens-inhouse/weather.md`), still empty. */
@Component({ selector: 'app-weather-module', template: '' })
export class WeatherModuleComponent {
  readonly content = input.required<WeatherScreen>();
  readonly live = input<LiveState>(LIVE_WAITING);
  readonly narrow = input<LiveNarrow>(() => undefined);
}
