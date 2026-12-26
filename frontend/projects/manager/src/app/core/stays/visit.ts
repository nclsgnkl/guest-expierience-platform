import type { StayDto } from '@gxp/api-client';

/** From here on a stay means "without departure" (backend/README.md, "Permanent stays"). */
const NO_DEPARTURE = Date.UTC(9999, 0, 1);
/** What such a stay is saved with. */
export const WITHOUT_DEPARTURE = '9999-12-31T00:00:00Z';

/** A stay with its times as points in time. */
export interface Visit {
  readonly id: number;
  readonly roomId: number;
  readonly guest: string;
  readonly from: Date;
  /** Undefined without a departure. */
  readonly until: Date | undefined;
}

export function visitOf(stay: StayDto): Visit {
  const until = new Date(stay.checkOut);
  return {
    id: stay.id!,
    roomId: stay.roomId,
    guest: stay.displayName,
    from: new Date(stay.checkIn),
    until: until.getTime() >= NO_DEPARTURE ? undefined : until,
  };
}

export function isHere({ from, until }: Visit, now: Date): boolean {
  return from <= now && (!until || until > now);
}
