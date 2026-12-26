import { Component, inject, input } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import type { RoomDto } from '@gxp/api-client';
import { NgIcon } from '@ng-icons/core';

import { HouseStore } from '../core/house/house.store';
import { TextService } from '../core/i18n/text.service';
import { PreviewComponent } from './preview.component';

/** Opens the preview, for any page. It is there as soon as there is a room to look at. */
@Component({
  selector: 'app-preview-button',
  imports: [NgIcon],
  template: `
    @if (house.current()?.rooms?.length) {
      <button
        type="button"
        class="button"
        [class.button--plain]="!!room()"
        [attr.aria-label]="
          room() ? t('preview.openFor', { room: room()!.displayName }) : t('preview.open')
        "
        (click)="open()"
      >
        <ng-icon name="phosphorEye" size="1.125rem" aria-hidden="true" />
        {{ t('preview.open') }}
      </button>
    }
  `,
  styles: `
    :host {
      flex: none;
    }
  `,
})
export class PreviewButtonComponent {
  /** The room to begin with; without one it is the first, and the button that of a whole page. */
  readonly room = input<Pick<RoomDto, 'id' | 'displayName'>>();
  private readonly dialogs = inject(MatDialog);
  protected readonly house = inject(HouseStore);
  protected readonly t = inject(TextService).t;

  protected open(): void {
    this.dialogs.open<PreviewComponent, number>(PreviewComponent, {
      data: this.room()?.id ?? this.house.current()!.rooms[0]!.id!,
      panelClass: 'side',
      position: { top: '0', right: '0' },
      height: '100dvh',
      maxWidth: '100vw',
      autoFocus: 'first-heading',
    });
  }
}
