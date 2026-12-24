import { DestroyRef, computed, inject, signal } from '@angular/core';

import { spinning } from '../../core/modules/loading-spinner.component';
import type { LiveState } from '../../core/modules/module-api';
import { age, boxTime, type Forecast } from './forecast';

const TICK_MS = 10_000;

/**
 * What section and widget make of their live data as the clock goes on: the core
 * never takes either back once it was ready. To call in an injection context.
 */
export function weatherState(live: () => LiveState) {
  const tick = signal(0);
  const timer = setInterval(() => tick.update((ticks) => ticks + 1), TICK_MS);
  inject(DestroyRef).onDestroy(() => clearInterval(timer));

  /** `WEATHER_LIVE` parsed it. */
  const forecast = computed(() => live().data as Forecast | null);

  const now = computed(() => {
    tick();
    const { receivedAt } = live();
    const known = forecast();
    return known && receivedAt !== null ? boxTime(known, receivedAt, Date.now()) : Date.now();
  });

  const state = computed<'ready' | 'loading' | 'unavailable'>(() => {
    const { receivedAt, failed, offline } = live();
    const known = forecast();
    if (known?.hours) {
      return age(known, now()) === 'expired' ? 'unavailable' : 'ready';
    }
    if (failed || offline) {
      return 'unavailable';
    }
    return known?.loading || receivedAt === null ? 'loading' : 'unavailable';
  });

  const waiting = spinning(() => state() === 'loading');

  return {
    /** There is one with hours whenever `view` is `ready`. */
    forecast,
    /** The box's time. */
    now,
    view: computed(() => (waiting() ? 'loading' : state())),
  };
}
