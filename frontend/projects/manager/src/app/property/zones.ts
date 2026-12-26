export interface ZoneGroup {
  /** The part of the world, as the names of the zones begin. */
  readonly name: string;
  readonly zones: readonly { readonly id: string; readonly name: string }[];
}

/** All time zones the browser knows, and that of the property in any case. */
export function zoneGroups(current: string): ZoneGroup[] {
  const ids = [...new Set([...Intl.supportedValuesOf('timeZone'), current])].sort();
  const groups = new Map<string, { id: string; name: string }[]>();
  for (const id of ids) {
    const name = id.split('/')[0]!;
    const zone = { id, name: id.replaceAll('_', ' ') };
    groups.set(name, [...(groups.get(name) ?? []), zone]);
  }
  return [...groups].map(([name, zones]) => ({ name, zones }));
}
