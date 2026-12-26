import type { HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  ActionCardDto,
  ManagerMenuService,
  ManagerRoomsService,
  MenuItemConfigEntryDto,
  RoomDto,
  WidgetConfigDto,
} from '@gxp/api-client';
import { Observable, map } from 'rxjs';

import { Stored } from '../page/stored';

/** What a room has set for itself, part by part; the property fills in the rest. */
@Injectable({ providedIn: 'root' })
export class RoomSettings {
  private readonly menus = inject(ManagerMenuService);
  private readonly rooms = inject(ManagerRoomsService);

  /** The room itself, with its picture and its start values. */
  room(id: number): Stored<RoomDto> {
    return new Stored<RoomDto>(
      () => this.rooms.getRoom(id, 'response'),
      (room, version) => this.rooms.updateRoom(id, room, version, 'response'),
    );
  }

  menu(id: number): Stored<MenuItemConfigEntryDto[]> {
    return new Stored<MenuItemConfigEntryDto[]>(
      () => this.menus.getRoomMenuConfig(id, 'response'),
      (entries, version) => this.menus.updateRoomMenuConfig(id, entries, version, 'response'),
    );
  }

  /** Null: those of the property. Empty: none. */
  cards(id: number): Stored<ActionCardDto[] | null> {
    return new Stored<ActionCardDto[] | null>(
      () => ownOf(this.menus.getRoomOwnCards(id, 'response')),
      (own, version) => ownOf(this.menus.updateRoomOwnCards(id, { own }, version, 'response')),
    );
  }

  /** Like the cards. */
  widgets(id: number): Stored<WidgetConfigDto[] | null> {
    return new Stored<WidgetConfigDto[] | null>(
      () => ownOf(this.menus.getRoomOwnWidgets(id, 'response')),
      (own, version) => ownOf(this.menus.updateRoomOwnWidgets(id, { own }, version, 'response')),
    );
  }
}

function ownOf<T>(
  answers: Observable<HttpResponse<{ own?: T[] | null }>>,
): Observable<HttpResponse<T[] | null>> {
  return answers.pipe(
    map((answer) => answer.clone<T[] | null>({ body: answer.body!.own ?? null })),
  );
}
