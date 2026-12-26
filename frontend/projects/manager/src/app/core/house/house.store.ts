import { Injectable, computed, inject, signal } from '@angular/core';
import { ManagerPropertyService, ManagerRoomsService, PropertyDto, RoomDto } from '@gxp/api-client';
import { firstValueFrom } from 'rxjs';

import { TextService } from '../i18n/text.service';
import { HouseTime } from '../time/house-time';

/** What nearly every page needs: the property and its rooms. */
@Injectable({ providedIn: 'root' })
export class HouseStore {
  private readonly properties = inject(ManagerPropertyService);
  private readonly roomService = inject(ManagerRoomsService);
  private readonly texts = inject(TextService);

  private readonly loaded = signal<{ property: PropertyDto; rooms: RoomDto[] } | undefined>(
    undefined,
  );
  private loading: Promise<void> | undefined;

  readonly current = this.loaded.asReadonly();
  /** Dates and times at the property, in the language of the app. */
  readonly time = computed(() => {
    const house = this.loaded();
    return house && new HouseTime(house.property.timezone, this.texts.language());
  });

  /** Reads both again; whoever asks meanwhile waits for the same answer. */
  load(): Promise<void> {
    this.loading ??= this.read().finally(() => (this.loading = undefined));
    return this.loading;
  }

  private async read(): Promise<void> {
    const [property, rooms] = await Promise.all([
      firstValueFrom(this.properties.getProperty()),
      firstValueFrom(this.roomService.listRooms()),
    ]);
    this.loaded.set({ property, rooms });
  }
}
