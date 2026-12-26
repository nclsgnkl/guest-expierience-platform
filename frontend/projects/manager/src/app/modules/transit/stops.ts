import type { TransitStopDto } from '@gxp/api-client';

const METRES_PER_DEGREE = 111_195;
const SAME_STOP_METRES = 500;

/** For the list; two stops may have the same name. */
export function keyOf({ name, lat, lon }: TransitStopDto): string {
  return `${name}/${lat}/${lon}`;
}

/** The box refuses the same stop twice; a newer timetable may have it a few metres further. */
export function isSame(stop: TransitStopDto, other: TransitStopDto): boolean {
  const north = (stop.lat - other.lat) * METRES_PER_DEGREE;
  const east = (stop.lon - other.lon) * METRES_PER_DEGREE * Math.cos((stop.lat * Math.PI) / 180);
  return (
    stop.name.toLowerCase() === other.name.toLowerCase() &&
    Math.hypot(north, east) <= SAME_STOP_METRES
  );
}
