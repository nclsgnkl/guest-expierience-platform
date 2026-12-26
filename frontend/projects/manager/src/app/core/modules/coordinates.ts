export interface Coordinates {
  readonly lat: number;
  readonly lon: number;
}

const NUMBER = String.raw`\d{1,3}(?:[.,]\d+)?`;
/** `49.0134`, `49,0134°` or `49°00'48.2"` */
const ANGLE = String.raw`(-?${NUMBER})\s*°?\s*(?:(${NUMBER})\s*['′’]\s*(?:(${NUMBER})\s*(?:["″”]|'')\s*)?)?`;
/** East is O in German. */
const LETTER = '([NSEOW])?';
/** The letters stand behind the numbers or before them. */
const PAIRS = [`${ANGLE}${LETTER}`, String.raw`${LETTER}\s*${ANGLE}`].map(
  (angle) => new RegExp(String.raw`^${angle}(?:\s*[,;]\s*|\s+)${angle}$`, 'i'),
);

/** Of a text as maps copy it, `49.0134, 12.1016`; undefined when it is something else. */
export function coordinatesOf(text: string): Coordinates | undefined {
  const [behind, before] = PAIRS.map((pattern) => pattern.exec(text.trim())?.slice(1));
  const parts =
    behind ?? (before && [...before.slice(1, 4), before[0], ...before.slice(5), before[4]]);
  const first = parts && angleOf(parts.slice(0, 4));
  const second = parts && angleOf(parts.slice(4));
  if (!first || !second) {
    return undefined;
  }
  const isTurned = first.axis === 'lon' || second.axis === 'lat';
  const [lat, lon] = isTurned ? [second, first] : [first, second];
  return lat.axis !== 'lon' &&
    lon.axis !== 'lat' &&
    Math.abs(lat.degrees) <= 90 &&
    Math.abs(lon.degrees) <= 180
    ? { lat: lat.degrees, lon: lon.degrees }
    : undefined;
}

function angleOf([degrees, minutes, seconds, letter]: (string | undefined)[]):
  { degrees: number; axis: 'lat' | 'lon' | undefined } | undefined {
  const [whole, sixtieths, rest] = [degrees, minutes, seconds].map((part) =>
    Number((part ?? '0').replace(',', '.')),
  ) as [number, number, number];
  if (sixtieths >= 60 || rest >= 60) {
    return undefined;
  }
  const side = letter?.toUpperCase();
  // a millionth of a degree is less than a step
  const size = minutes
    ? +(Math.abs(whole) + sixtieths / 60 + rest / 3600).toFixed(6)
    : Math.abs(whole);
  const isNegative = degrees!.startsWith('-') !== (side === 'S' || side === 'W');
  return {
    degrees: isNegative ? -size : size,
    axis: side ? (side === 'N' || side === 'S' ? 'lat' : 'lon') : undefined,
  };
}
