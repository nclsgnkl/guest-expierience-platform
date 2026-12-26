import { describe, expect, it } from 'vitest';

import { coordinatesOf } from './coordinates';

describe('coordinatesOf', () => {
  it.each([
    ['49.0134, 12.1016', 49.0134, 12.1016],
    [' 49,0134, 12,1016 ', 49.0134, 12.1016],
    ['49,0134 12,1016', 49.0134, 12.1016],
    ['49.0134° N, 12.1016° E', 49.0134, 12.1016],
    ['-33.86;151.21', -33.86, 151.21],
  ])('reads %s', (text, lat, lon) => {
    expect(coordinatesOf(text)).toEqual({ lat, lon });
  });

  it.each(['Regensburg', '93053 Regensburg', '49.0134', '120.5, 12.1', 'Halle 7, 8'])(
    'takes %s for something else',
    (text) => expect(coordinatesOf(text)).toBeUndefined(),
  );
});
