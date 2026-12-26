import { Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TextKey, TextService } from '../core/i18n/text.service';
import type { HouseTime } from '../core/time/house-time';
import type { StayEntry, StayState } from './stays.model';

const STATE_TEXTS: Record<StayState, TextKey> = {
  leavesToday: 'stays.leavesToday',
  comesToday: 'stays.comesToday',
  here: 'stays.here',
  planned: 'stays.planned',
  past: 'stays.past',
  cancelled: 'stays.cancelled',
};

/** Stays as rows on the PC and as cards on the phone; a touch anywhere on one opens it. */
@Component({
  selector: 'app-stay-table',
  imports: [RouterLink],
  // the roles are written out, because cards are no table to a browser
  template: `
    <table role="table" [attr.aria-label]="name()">
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader">{{ t('stays.guest') }}</th>
          <th role="columnheader">{{ t('stays.room') }}</th>
          <th role="columnheader">{{ t('overview.arrival') }}</th>
          <th role="columnheader">{{ t('overview.departure') }}</th>
          <th role="columnheader">{{ t('stays.state') }}</th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        @for (entry of entries(); track entry.id) {
          <tr class="stay" role="row">
            <td class="stay__guest" role="cell">
              <a class="stay__open" [routerLink]="['/stays', entry.id]">{{ entry.guest }}</a>
            </td>
            <td class="stay__room" role="cell">{{ entry.room }}</td>
            <td class="stay__from" role="cell">{{ time().dateTime(entry.from, now()) }}</td>
            <td class="stay__until" role="cell">
              {{ entry.until ? time().dateTime(entry.until, now()) : t('stays.noDeparture') }}
            </td>
            <td class="stay__state" role="cell">
              <span class="badge" [class]="'badge--' + entry.state">{{
                t(stateTexts[entry.state])
              }}</span>
            </td>
          </tr>
        }
      </tbody>
    </table>
  `,
  styleUrl: './stay-table.component.css',
})
export class StayTableComponent {
  readonly name = input.required<string>();
  readonly entries = input.required<readonly StayEntry[]>();
  readonly now = input.required<Date>();
  readonly time = input.required<HouseTime>();
  protected readonly t = inject(TextService).t;
  protected readonly stateTexts = STATE_TEXTS;
}
