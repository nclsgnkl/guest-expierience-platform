import { describe, expect, it } from 'vitest';

import { coordinatesOf } from './coordinates';

describe('coordinatesOf', () => {
  it.each([
    ['49.0134, 12.1016', 49.0134, 12.1016],
    [' 49,0134, 12,1016 ', 49.0134, 12.1016],
    ['49,0134 12,1016', 49.0134, 12.1016],
    ['49.0134° N, 12.1016° E', 49.0134, 12.1016],
    ['-33.86;151.21', -33.86, 151.21],
    [`49°00'36.0"N 12°06'00.0"E`, 49.01, 12.1],
    ['33° 30′ S, 70° 36′ W', -33.5, -70.6],
    ['N 49.01 O 12.1', 49.01, 12.1],
    ['12.1° E, 49.01° N', 49.01, 12.1],
  ])('reads %s', (text, lat, lon) => {
    expect(coordinatesOf(text)).toEqual({ lat, lon });
  });

  it.each([
    'Regensburg',
    '93053 Regensburg',
    '49.0134',
    '120.5, 12.1',
    'Halle 7, 8',
    '49.01 N, 12.1 N',
    `49°72'00"N 12°06'00"E`,
  ])('takes %s for something else', (text) => expect(coordinatesOf(text)).toBeUndefined());
});
