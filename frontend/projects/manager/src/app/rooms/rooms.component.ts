import { Component, DOCUMENT, afterRenderEffect, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink, RouterOutlet } from '@angular/router';
import { ManagerDevicesService } from '@gxp/api-client';
import { NgIcon } from '@ng-icons/core';
import { firstValueFrom } from 'rxjs';

import { HouseStore } from '../core/house/house.store';
import { TextService } from '../core/i18n/text.service';
import { Reading } from '../core/page/reading';
import { pairedOf } from '../core/screens/screen';
import { PreviewButtonComponent } from '../preview/preview-button.component';
import { ScreenStateComponent } from './screen-state.component';

/** All rooms with their screens. The editors open over it. */
@Component({
  selector: 'app-rooms',
  imports: [NgIcon, PreviewButtonComponent, RouterLink, RouterOutlet, ScreenStateComponent],
  templateUrl: './rooms.component.html',
  styleUrl: './rooms.component.css',
})
export class RoomsComponent {
  private readonly house = inject(HouseStore);
  private readonly devices = inject(ManagerDevicesService);
  private readonly document = inject(DOCUMENT);
  private readonly wanted = toSignal(inject(ActivatedRoute).fragment);
  private shown: string | null | undefined;
  protected readonly t = inject(TextService).t;

  protected readonly reading = new Reading(async () => {
    const [devices] = await Promise.all([
      firstValueFrom(this.devices.listDevices()),
      this.house.load(),
    ]);
    return devices;
  });
  protected readonly view = computed(() => {
    const house = this.house.current();
    const read = this.reading.current();
    if (!house || !read) {
      return undefined;
    }
    const screens = pairedOf(read.value);
    return {
      now: read.at,
      rooms: house.rooms.map(({ id, displayName }) => ({
        id: id!,
        name: displayName,
        screens: screens.filter(({ roomId }) => roomId === id),
      })),
    };
  });

  constructor() {
    // the rooms come later than the browser looks for the one in the address
    afterRenderEffect(() => {
      const wanted = this.wanted();
      if (this.view() && wanted !== this.shown) {
        this.shown = wanted;
        const room = wanted && this.document.getElementById(wanted);
        if (room) {
          room.focus({ preventScroll: true });
          room.scrollIntoView({ block: 'center' });
        }
      }
    });
  }
}
