import { Component, OnInit, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { RoomPage, roomLink } from '../guest-app/sections';
import { HouseStore } from '../house/house.store';
import { TextService } from '../i18n/text.service';
import { Deviating, RoomOverrides } from './room-overrides';

const PAGES: Record<Deviating, RoomPage> = {
  artwork: 'look',
  language: 'look',
  appearance: 'look',
  menu: 'menu',
  cards: 'home',
  widgets: 'home',
};

/**
 * On a page of the property: which rooms have something else there, and the way to them. There is
 * nothing to see as long as all rooms follow the property, or while the box doesn't answer.
 */
@Component({
  selector: 'app-deviating-rooms',
  imports: [RouterLink],
  template: `
    @if (links(); as links) {
      <p class="hint rooms">
        {{
          links.length === 1 ? t('deviation.room') : t('deviation.rooms', { count: links.length })
        }}
        @for (link of links; track link.path) {
          <a class="link" [routerLink]="link.path">{{ link.text }}</a>
        }
      </p>
    }
  `,
  styles: `
    .rooms {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      column-gap: 0.75rem;
      overflow-wrap: anywhere;
    }
  `,
})
export class DeviatingRoomsComponent implements OnInit {
  readonly what = input.required<Deviating>();

  private readonly house = inject(HouseStore);
  private readonly overrides = inject(RoomOverrides);
  protected readonly t = inject(TextService).t;
  protected readonly links = computed(() => {
    const rooms = this.house.current()?.rooms ?? [];
    const own = rooms.filter((room) => this.overrides.isOwn(room, this.what()));
    return own.length > 0
      ? own.map(({ id }) => roomLink(id!, rooms, PAGES[this.what()]))
      : undefined;
  });

  ngOnInit(): void {
    if (PAGES[this.what()] !== 'look') {
      this.overrides.load().catch(() => undefined);
    }
  }
}
