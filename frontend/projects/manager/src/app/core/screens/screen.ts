import type { DeviceDto } from '@gxp/api-client';

/** Screens ask the box every 30 seconds, and it notes that once a minute. */
const SILENT_AFTER_MS = 5 * 60_000;

/** Without the revoked ones, which nobody needs to see again. */
export function pairedOf(devices: readonly DeviceDto[]): DeviceDto[] {
  return devices.filter((device) => !device.revokedAt);
}

/** A screen that never reported counts from when it was paired. */
export function lastSeen(device: DeviceDto): Date {
  return new Date(device.lastSeenAt ?? device.createdAt);
}

export function isSilent(device: DeviceDto, now: Date): boolean {
  return now.getTime() - lastSeen(device).getTime() > SILENT_AFTER_MS;
}
