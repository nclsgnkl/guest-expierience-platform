import { StayDto, StayStatus } from '@gxp/api-client';

import type { TextKey } from '../core/i18n/text.service';
import { WITHOUT_DEPARTURE, visitOf } from '../core/stays/visit';
import type { Day } from '../core/time/days';
import type { HouseTime } from '../core/time/house-time';
import { clockTyped } from '../core/time/typed';

/** What the fields of the editor hold. */
export interface StayForm {
  roomId: number | null;
  guest: string;
  /** Null also while something is typed that is no date. */
  arrival: Day | null;
  arrivalTime: string;
  departure: Day | null;
  departureTime: string;
  withoutDeparture: boolean;
  /** Empty: like the room. */
  language: string;
  appearance: string;
}

export type StayField = Exclude<keyof StayForm, 'withoutDeparture'>;

export function formOf(stay: StayDto, time: HouseTime, usualDepartureTime: string): StayForm {
  const { from, until } = visitOf(stay);
  return {
    roomId: stay.roomId,
    guest: stay.displayName,
    arrival: time.day(from),
    arrivalTime: time.time(from),
    departure: until ? time.day(until) : null,
    departureTime: until ? time.time(until) : usualDepartureTime,
    withoutDeparture: !until,
    language: stay.language ?? '',
    appearance: stay.appearance ?? '',
  };
}

/**
 * The stay to save, or the fields that keep it from being one.
 *
 * @param stay what is stored, undefined for a new one. A time that nobody changed is kept to the
 *             second, also where the clock at the property shows it twice.
 */
export function stayOf(
  form: StayForm,
  time: HouseTime,
  stay: StayDto | undefined,
): { stay: StayDto } | { problems: Partial<Record<StayField, TextKey>> } {
  const problems: Partial<Record<StayField, TextKey>> = {};
  if (form.roomId === null) {
    problems.roomId = 'field.roomMissing';
  }
  if (!form.guest.trim()) {
    problems.guest = 'stay.guestMissing';
  }

  const kept = stay && formOf(stay, time, '');
  const read = (end: 'arrival' | 'departure', stored: string | undefined): string | undefined => {
    const day = form[end];
    const clock = clockTyped(form[`${end}Time`]);
    if (!day) {
      problems[end] = 'stay.dateWrong';
    }
    if (!clock) {
      problems[`${end}Time`] = 'stay.timeWrong';
    }
    if (!day || !clock) {
      return undefined;
    }
    return kept && stored && day === kept[end] && clock === kept[`${end}Time`]
      ? stored
      : time.at(day, clock).toISOString();
  };
  const checkIn = read('arrival', stay?.checkIn);
  const checkOut = !form.withoutDeparture
    ? read('departure', stay?.checkOut)
    : kept?.withoutDeparture
      ? stay!.checkOut
      : WITHOUT_DEPARTURE;
  if (checkIn && checkOut && new Date(checkOut) <= new Date(checkIn)) {
    problems.departure = 'stay.departureFirst';
  }

  if (Object.keys(problems).length > 0) {
    return { problems };
  }
  return {
    stay: {
      status: StayStatus.Booked,
      ...stay,
      roomId: form.roomId!,
      displayName: form.guest.trim(),
      checkIn: checkIn!,
      checkOut: checkOut!,
      language: (form.language || undefined) as StayDto['language'],
      appearance: (form.appearance || undefined) as StayDto['appearance'],
    },
  };
}
