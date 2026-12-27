import type { Topic } from './topic';

const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

/**
 * Puts what was entered here on top of what somebody else has saved meanwhile, topic by topic.
 * Where both have changed the same, it is what was entered here. The order is the one from here,
 * if it was changed here; topics that only the other side has go to the end.
 */
export function merged(
  before: readonly Topic[],
  mine: readonly Topic[],
  theirs: readonly Topic[],
): { topics: Topic[]; clashes: Topic[] } {
  const [was, my, their] = [before, mine, theirs].map(
    (topics) => new Map(topics.map((topic) => [topic.id, topic])),
  ) as [Map<string, Topic>, Map<string, Topic>, Map<string, Topic>];
  const inBoth = (one: Map<string, Topic>, other: Map<string, Topic>) =>
    [...one.keys()].filter((id) => other.has(id));
  const isSorted = !same(inBoth(was, my), inBoth(my, was));

  const topics: Topic[] = [];
  const clashes: Topic[] = [];
  for (const id of new Set((isSorted ? [my, their] : [their, my]).flatMap((m) => [...m.keys()]))) {
    const [old, here, there] = [was.get(id), my.get(id), their.get(id)];
    const isChanged = !same(old, here);
    const topic = isChanged ? here : there;
    if (topic) {
      topics.push(topic);
    }
    if (isChanged && !same(old, there) && !same(here, there)) {
      // one side still has it, also where it was deleted here
      clashes.push((here ?? there)!);
    }
  }
  return { topics, clashes };
}
