import { inject } from '@angular/core';

import { Coordinates, LOCALES, TextService, moduleTexts } from '../../core/modules/module-api';
import { NearestCity, nearestCity } from './position';
import { SURROUNDINGS_TEXTS } from './surroundings.texts';

/** So near to its middle a place is in the city. */
const IN_CITY_METRES = 1_000;

/** For a field of a component: distances and positions as somebody reads them. */
export function surroundingsWords() {
  const t = moduleTexts(SURROUNDINGS_TEXTS);
  const { language } = inject(TextService);
  const number = (value: number, digits: number) =>
    value.toLocaleString(LOCALES[language()], { maximumFractionDigits: digits });

  const distance = (metres: number): string =>
    metres < 950
      ? t('metres', { count: Math.round(metres / 50) * 50 })
      : t('kilometres', { count: number(metres / 1000, metres < 9_950 ? 1 : 0) });

  const byCity = ({ city, metres, direction }: NearestCity): string => {
    const name = city.name[language()];
    return metres < IN_CITY_METRES
      ? t('inCity', { city: name })
      : t('nearCity', { distance: distance(metres), direction: t(direction), city: name });
  };

  return {
    t,
    distance,
    /** `49,0134° Nord, 12,1016° Ost` */
    degrees: ({ lat, lon }: Coordinates): string =>
      t('read', {
        lat: t(lat < 0 ? 'south' : 'north', { degrees: number(Math.abs(lat), 5) }),
        lon: t(lon < 0 ? 'west' : 'east', { degrees: number(Math.abs(lon), 5) }),
      }),
    /** `3 km südlich von Regensburg` */
    whereabouts: (at: Coordinates): string => byCity(nearestCity(at)),
  };
}
