import { Component, computed, inject, input } from '@angular/core';
import type { DeviceDto } from '@gxp/api-client';

import { HouseStore } from '../core/house/house.store';
import { TextService } from '../core/i18n/text.service';
import { isSilent, lastSeen } from '../core/screens/screen';

const MINUTE_MS = 60_000;

/** When a screen last reported, and whether it should have since. */
@Component({
  selector: 'app-screen-state',
  template: `
    <span class="seen">{{ seenText() }}</span>
    <span class="state" [class.state--silent]="silent()">{{
      t(silent() ? 'screen.silent' : 'screen.on')
    }}</span>
  `,
  styles: `
    :host {
      display: flex;
      flex: 1;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0 1rem;
    }

    .seen {
      color: var(--color-text-muted);
      font-size: 0.875rem;
    }

    .state {
      /* where the parent lays it out in a grid */
      grid-area: 1 / 2 / span 2;
      display: flex;
      align-items: center;
      gap: 0.5rem;
      color: var(--color-ok);
      font-size: 0.875rem;
      font-weight: 600;
    }

    .state::before {
      content: '';
      width: 0.625rem;
      height: 0.625rem;
      border-radius: 50%;
      background: currentcolor;
    }

    .state--silent {
      color: var(--color-warning);
    }
  `,
})
export class ScreenStateComponent {
  readonly screen = input.required<DeviceDto>();
  readonly now = input.required<Date>();
  private readonly house = inject(HouseStore);
  protected readonly t = inject(TextService).t;

  protected readonly silent = computed(() => isSilent(this.screen(), this.now()));
  protected readonly seenText = computed(() => {
    if (!this.screen().lastSeenAt) {
      return this.t('screen.never');
    }
    const at = lastSeen(this.screen());
    const now = this.now();
    const time = this.house.time()!;
    const minutes = Math.floor((now.getTime() - at.getTime()) / MINUTE_MS);
    let text: string;
    if (minutes < 2) {
      // the box notes it only once a minute
      text = this.t('screen.justNow');
    } else if (minutes < 60) {
      text = this.t('screen.minutesAgo', { minutes });
    } else if (time.day(at) === time.day(now)) {
      text = this.t('overview.todayAt', { time: time.time(at) });
    } else {
      text = time.dateTime(at, now);
    }
    return this.t('screen.seen', { time: text });
  });
}
