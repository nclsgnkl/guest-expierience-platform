import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon } from '@ng-icons/core';

import { HouseStore } from '../house/house.store';
import { TextKey, TextService } from '../i18n/text.service';
import { PreviewButtonComponent } from '../../preview/preview-button.component';

/** The top of a page that edits for one room what its namesake edits for the property. */
@Component({
  selector: 'app-room-head',
  imports: [NgIcon, PreviewButtonComponent, RouterLink],
  template: `
    <a class="link back" routerLink="/rooms" [fragment]="'room-' + roomId()">
      <ng-icon name="phosphorCaretLeft" size="1.125rem" aria-hidden="true" />
      {{ t('nav.rooms') }}
    </a>
    <header class="head">
      <h1>
        {{ room() ? t('room.page', { page: t(page()), room: room()!.displayName }) : t(page()) }}
      </h1>
      @if (room(); as room) {
        <app-preview-button [room]="room" />
      }
    </header>
  `,
  styles: `
    .back {
      gap: 0.25rem;
      margin: -0.75rem 0 0.25rem -0.25rem;
      text-decoration: none;
    }

    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      margin-bottom: 1.25rem;
    }

    h1 {
      min-width: 0;
      overflow-wrap: anywhere;
    }
  `,
})
export class RoomHeadComponent {
  readonly roomId = input.required<number>();
  readonly page = input.required<TextKey>();

  private readonly house = inject(HouseStore);
  protected readonly t = inject(TextService).t;
  protected readonly room = computed(() =>
    this.house.current()?.rooms.find(({ id }) => id === this.roomId()),
  );
}
