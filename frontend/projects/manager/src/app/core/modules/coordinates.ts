export interface Coordinates {
  readonly lat: number;
  readonly lon: number;
}

const NUMBER = String.raw`(-?\d{1,3}(?:[.,]\d+)?)\s*°?`;
const PAIR = new RegExp(String.raw`^${NUMBER}\s*N?\s*[,;\s]\s*${NUMBER}\s*[EO]?$`, 'i');

/** Of a text as maps copy it, `49.0134, 12.1016`; undefined when it is something else. */
export function coordinatesOf(text: string): Coordinates | undefined {
  const [lat, lon] = (PAIR.exec(text.trim()) ?? [])
    .slice(1)
    .map((number) => Number(number.replace(',', '.')));
  return lat !== undefined && lon !== undefined && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
    ? { lat, lon }
    : undefined;
}
