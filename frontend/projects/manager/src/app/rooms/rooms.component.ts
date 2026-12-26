import { Component, DOCUMENT, afterRenderEffect, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink, RouterOutlet } from '@angular/router';
import { ManagerDevicesService, ManagerMenuService } from '@gxp/api-client';
import { NgIcon } from '@ng-icons/core';
import { firstValueFrom } from 'rxjs';

import { sectionsOf, textIn } from '../core/guest-app/sections';
import { exampleOf } from '../core/guest-texts/placeholders';
import { HouseStore } from '../core/house/house.store';
import { TextService } from '../core/i18n/text.service';
import { Reading } from '../core/page/reading';
import { RoomOverrides } from '../core/rooms/room-overrides';
import { RoomSettings } from '../core/rooms/room-settings';
import { pairedOf } from '../core/screens/screen';
import { PreviewButtonComponent } from '../preview/preview-button.component';
import { HouseScreen, deviationsOf } from './deviations';
import { RoomDeviationsComponent } from './room-deviations.component';
import { ScreenStateComponent } from './screen-state.component';

/** All rooms with their screens and what is different in them. The editors open over it. */
@Component({
  selector: 'app-rooms',
  imports: [
    NgIcon,
    PreviewButtonComponent,
    RoomDeviationsComponent,
    RouterLink,
    RouterOutlet,
    ScreenStateComponent,
  ],
  templateUrl: './rooms.component.html',
  styleUrl: './rooms.component.css',
})
export class RoomsComponent {
  private readonly house = inject(HouseStore);
  private readonly devices = inject(ManagerDevicesService);
  private readonly menu = inject(ManagerMenuService);
  private readonly overrides = inject(RoomOverrides);
  private readonly settings = inject(RoomSettings);
  private readonly texts = inject(TextService);
  private readonly document = inject(DOCUMENT);
  private readonly wanted = toSignal(inject(ActivatedRoute).fragment);
  private shown: string | null | undefined;
  protected readonly t = this.texts.t;

  protected readonly reading = new Reading(async () => {
    const [devices, sections, offered, menu] = await Promise.all([
      firstValueFrom(this.devices.listDevices()),
      firstValueFrom(this.menu.getMenuCatalogue()),
      firstValueFrom(this.menu.getHomeCatalogue()),
      firstValueFrom(this.menu.getMenuConfig()),
      this.overrides.load(),
      this.house.load(),
    ]);
    return { devices, sections, offered, menu };
  });
  protected readonly view = computed(() => {
    const house = this.house.current();
    const read = this.reading.current();
    if (!house || !read) {
      return undefined;
    }
    const { devices, sections, offered, menu } = read.value;
    const screens = pairedOf(devices);
    const language = this.texts.language();
    const screen: HouseScreen = {
      sections,
      menu,
      offered,
      titleOf: (title) => {
        const text = textIn(title, language);
        return exampleOf(text, language, house.property) ?? text;
      },
    };
    const names = sectionsOf(sections, menu, language);
    return {
      now: read.at,
      sectionName: (key: string) => names.get(key)?.name ?? key,
      rooms: house.rooms.map((room) => ({
        id: room.id!,
        name: room.displayName,
        screens: screens.filter(({ roomId }) => roomId === room.id),
        deviations: deviationsOf(room, this.overrides.of(room.id!), screen, this.settings, {
          t: this.t,
          language,
        }),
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
