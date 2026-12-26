import type {
  MenuItemConfigEntryDto,
  MenuItemDefinitionDto,
  RoomDto,
  RoomOverridesDto,
} from '@gxp/api-client';

import { Box, PROPERTY } from './box';
import { OFFERED } from './guest-screen';

/** For specs: answers what the page with all rooms asks for besides the screens. */
export async function answerRooms(
  box: Box,
  rooms: RoomDto[],
  {
    property = PROPERTY as object,
    sections = [] as MenuItemDefinitionDto[],
    menu = [] as MenuItemConfigEntryDto[],
    overrides = [] as RoomOverridesDto[],
  } = {},
): Promise<void> {
  box.answer(await box.request('GET', '/api/manager/menu/catalogue'), sections);
  box.answer(await box.request('GET', '/api/manager/home-catalogue'), OFFERED);
  box.answer(await box.request('GET', '/api/manager/menu-config'), menu);
  box.answer(await box.request('GET', '/api/manager/room-overrides'), overrides);
  await box.answerHouse(rooms, property);
}
