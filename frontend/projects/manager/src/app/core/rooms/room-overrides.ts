import { Injectable, inject, signal } from '@angular/core';
import {
  ManagerMenuService,
  MenuItemConfigEntryDto,
  RoomDto,
  RoomOverridesDto,
} from '@gxp/api-client';
import { firstValueFrom } from 'rxjs';

/** What a room can have of its own instead of what the property has. */
export type Deviating = 'artwork' | 'language' | 'appearance' | 'menu' | 'cards' | 'widgets';

/** What the rooms have set for themselves in menu, cards and widgets. */
@Injectable({ providedIn: 'root' })
export class RoomOverrides {
  private readonly menu = inject(ManagerMenuService);
  private readonly loaded = signal<readonly RoomOverridesDto[] | undefined>(undefined);
  private loading: Promise<void> | undefined;

  readonly current = this.loaded.asReadonly();

  /** Reads it again; whoever asks meanwhile waits for the same answer. */
  load(): Promise<void> {
    this.loading ??= firstValueFrom(this.menu.listRoomOverrides())
      .then((rooms) => this.loaded.set(rooms))
      .finally(() => (this.loading = undefined));
    return this.loading;
  }

  /** Undefined for a room without any. */
  of(roomId: number): RoomOverridesDto | undefined {
    return this.loaded()?.find((room) => room.roomId === roomId);
  }

  isOwn(room: RoomDto, what: Deviating): boolean {
    const own = this.of(room.id!);
    // the box writes null for what is not set, whatever the client's types say
    switch (what) {
      case 'artwork':
        return room.artworkAssetId != null;
      case 'language':
        return room.defaultLanguage != null;
      case 'appearance':
        return room.defaultAppearance != null;
      case 'menu':
        return !!own?.menu.some(holdsSomething);
      case 'cards':
      case 'widgets':
        return own?.[what] != null;
    }
  }
}

/** Whether an entry of a menu sets anything at all. */
export function holdsSomething({
  enabled,
  sortIndex,
  iconOverride,
  label,
}: MenuItemConfigEntryDto): boolean {
  return (
    enabled != null ||
    sortIndex != null ||
    iconOverride != null ||
    Object.keys(label ?? {}).length > 0
  );
}
