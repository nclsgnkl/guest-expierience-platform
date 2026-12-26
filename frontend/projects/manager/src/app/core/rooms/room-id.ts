import type { ActivatedRoute } from '@angular/router';

/** The room in the address of a page that the property has too; undefined there. */
export function idIn(route: ActivatedRoute): number | undefined {
  const id = route.snapshot.paramMap.get('id');
  return id === null ? undefined : Number(id);
}
