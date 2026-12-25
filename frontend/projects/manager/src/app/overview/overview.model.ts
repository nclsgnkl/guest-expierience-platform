import { DeviceDto, RoomDto, StayDto, StayStatus } from '@gxp/api-client';

import type { HouseTime } from '../core/time/house-time';

/** Screens ask the box every 30 seconds, and it notes that once a minute. */
const SILENT_AFTER_MS = 5 * 60_000;
/** From here on a stay means "without departure" (backend/README.md, "Permanent stays"). */
const NO_DEPARTURE = Date.UTC(9999, 0, 1);

export interface Visit {
  readonly guest: string;
  readonly from: Date;
  /** Undefined without a departure. */
  readonly until: Date | undefined;
}

export interface RoomState {
  readonly id: number;
  readonly name: string;
  readonly screen: 'on' | 'silent' | 'none';
  readonly current: Visit | undefined;
  readonly next: Visit | undefined;
}

export interface TodayEntry {
  readonly kind: 'arrival' | 'departure';
  readonly at: Date;
  readonly guest: string;
  readonly room: string;
}

export interface SilentScreen {
  readonly id: number;
  readonly room: string;
  /** Only where the room has several screens. */
  readonly device: string | undefined;
  readonly since: Date;
}

export interface Overview {
  readonly now: Date;
  readonly silent: readonly SilentScreen[];
  readonly today: readonly TodayEntry[];
  readonly rooms: readonly RoomState[];
}

export function overviewOf(
  rooms: readonly RoomDto[],
  stays: readonly StayDto[],
  devices: readonly DeviceDto[],
  now: Date,
  time: HouseTime,
): Overview {
  const booked = stays
    .filter((stay) => stay.status === StayStatus.Booked)
    .map((stay) => ({ roomId: stay.roomId, ...visitOf(stay) }))
    .sort((a, b) => a.from.getTime() - b.from.getTime());
  const active = devices.filter((device) => !device.revokedAt);
  const isSilent = (device: DeviceDto) =>
    now.getTime() - lastSeen(device).getTime() > SILENT_AFTER_MS;
  const nameOf = (roomId: number) => rooms.find((room) => room.id === roomId)?.displayName ?? '';

  const today = booked.flatMap(({ roomId, guest, from, until }): TodayEntry[] => {
    const isToday = (at: Date | undefined): at is Date => !!at && time.day(at) === time.day(now);
    const room = nameOf(roomId);
    return [
      ...(isToday(from) ? [{ kind: 'arrival' as const, at: from, guest, room }] : []),
      ...(isToday(until) ? [{ kind: 'departure' as const, at: until, guest, room }] : []),
    ];
  });

  return {
    now,
    silent: active.filter(isSilent).map((device) => ({
      id: device.id!,
      room: nameOf(device.roomId),
      device:
        active.filter((other) => other.roomId === device.roomId).length > 1
          ? device.name
          : undefined,
      since: lastSeen(device),
    })),
    today: today.sort((a, b) => a.at.getTime() - b.at.getTime() || b.kind.localeCompare(a.kind)),
    rooms: rooms.map((room) => {
      const screens = active.filter((device) => device.roomId === room.id);
      const visits = booked.filter((visit) => visit.roomId === room.id);
      return {
        id: room.id!,
        name: room.displayName,
        screen: screens.length === 0 ? 'none' : screens.some(isSilent) ? 'silent' : 'on',
        current: visits.find(({ from, until }) => from <= now && (!until || until > now)),
        next: visits.find(({ from }) => from > now),
      };
    }),
  };
}

function visitOf(stay: StayDto): Visit {
  const until = new Date(stay.checkOut);
  return {
    guest: stay.displayName,
    from: new Date(stay.checkIn),
    until: until.getTime() >= NO_DEPARTURE ? undefined : until,
  };
}

/** A screen that never reported counts from when it was paired. */
function lastSeen(device: DeviceDto): Date {
  return new Date(device.lastSeenAt ?? device.createdAt);
}
