import type { LocalizedText } from '../../core/modules/module-api';
import type { Place } from './place';

/** Everything the page edits. */
export interface SurroundingsForm {
  position: string;
  automatic: boolean;
  signature: LocalizedText;
  places: Place[];
}

/** What both have changed, each in another way. */
export interface Clashes {
  readonly position: boolean;
  readonly signature: boolean;
  /** Their keys. */
  readonly places: readonly string[];
}

const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

/**
 * Puts what was entered here on top of what somebody else has saved meanwhile, place by place.
 * Where both have changed the same, it is what was entered here.
 */
export function merged(
  before: SurroundingsForm,
  mine: SurroundingsForm,
  theirs: SurroundingsForm,
): { form: SurroundingsForm; clashes: Clashes } {
  const choice = <T>(was: T, my: T, their: T) => ({
    value: same(was, my) ? their : my,
    clashes: !same(was, my) && !same(was, their) && !same(my, their),
  });
  const position = choice(before.position, mine.position, theirs.position);
  const signature = choice(before.signature, mine.signature, theirs.signature);
  const automatic = choice(before.automatic, mine.automatic, theirs.automatic);

  const [was, my, their] = [before, mine, theirs].map(
    ({ places }) => new Map(places.map((place) => [place.key, place])),
  ) as [Map<string, Place>, Map<string, Place>, Map<string, Place>];
  const places: Place[] = [];
  const clashes: string[] = [];
  for (const key of new Set([...their.keys(), ...my.keys()])) {
    const place = choice(was.get(key), my.get(key), their.get(key));
    if (place.value) {
      places.push(place.value);
    }
    if (place.clashes) {
      clashes.push(key);
    }
  }
  return {
    form: {
      position: position.value,
      automatic: automatic.value,
      signature: signature.value,
      places,
    },
    clashes: { position: position.clashes, signature: signature.clashes, places: clashes },
  };
}
