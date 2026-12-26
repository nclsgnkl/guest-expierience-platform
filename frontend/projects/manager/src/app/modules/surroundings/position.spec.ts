import { describe, expect, it } from 'vitest';

import { haveOneMap, nearestCity, positionOf, turned } from './position';

const PLACE = { lat: 49.0134, lon: 12.1016 };

describe('positionOf', () => {
  it.each([
    '49.0134, 12.1016',
    'https://www.google.com/maps/place/Dom/@49.02,12.2,17z/data=!3m1!4b1!4m6!3m5!1s0x47:0x5!8m2!3d49.0134!4d12.1016!16s',
    'https://www.google.com/maps/search/?api=1&query=49.0134%2C12.1016',
    'https://www.google.com/maps/search/49.0134,+12.1016?entry=tts',
    'https://maps.google.com/?q=49.0134,12.1016(Haus)',
    'Unser Haus\nhttps://maps.apple.com/?ll=49.0134,12.1016&q=Haus&t=m',
    'https://maps.apple.com/place?address=Domplatz&coordinate=49.0134,12.1016&name=Dom',
    'https://www.openstreetmap.org/?mlat=49.0134&mlon=12.1016#map=17/49.02/12.2',
    'geo:49.0134,12.1016?z=17',
  ])('reads the place in %s', (text) => {
    expect(positionOf(text)).toEqual({ at: PLACE, isMiddle: false });
  });

  it.each([
    'https://www.google.de/maps/@49.0134,12.1016,17z?entry=ttu',
    'www.openstreetmap.org/#map=17/49.0134/12.1016&layers=N',
    '<iframe src="https://www.google.com/maps/embed?pb=!1m18!1d2!2d12.1016!3d49.0134!2m3" width="600">',
  ])('knows that %s only shows a part of the map', (text) => {
    expect(positionOf(text)).toEqual({ at: PLACE, isMiddle: true });
  });

  it.each([
    ['https://maps.app.goo.gl/AbCdEf123', 'short-link'],
    ['https://maps.apple/p/AbCdEf', 'short-link'],
    ['https://osm.org/go/0JAt~xYz--', 'short-link'],
    ['https://www.google.com/maps/place/Regensburg/', 'link-without'],
    ['https://www.google.com/maps/@149.0,12.1,17z', 'link-without'],
    ['Domplatz 1, 93047 Regensburg', 'unreadable'],
    [' ', 'none'],
  ])('says about %s: %s', (text, problem) => {
    expect(positionOf(text)).toBe(problem);
  });
});

describe('where a position is', () => {
  it('goes by the nearest larger city', () => {
    const { city, direction, metres } = nearestCity({ lat: 48.9, lon: 12.1 });
    expect([city.name.de, direction, Math.round(metres / 1000)]).toEqual(['Regensburg', 's', 13]);
    expect(nearestCity({ lat: 48.2, lon: 11.9 }).direction).toBe('e');
  });

  it('is probably turned round when only the other way makes sense', () => {
    expect(turned({ lat: 12.1016, lon: 49.0134 })).toEqual(PLACE);
    expect(turned(PLACE)).toBeUndefined();
    expect(turned({ lat: -48, lon: -20 })).toBeUndefined();
  });

  it('needs another map as soon as the box would load another one', () => {
    expect(haveOneMap(PLACE, { lat: 49.04, lon: 12.14 })).toBe(true);
    expect(haveOneMap(PLACE, { lat: 49.06, lon: 12.14 })).toBe(false);
  });
});
