/** How many places the side bar of the guest app has; with more sections the last one is "Mehr". */
const PLACES = 5;

/**
 * After how many sections "Mehr" begins, with this many in the menu; undefined when all fit. The
 * same rule as in the guest app: the spec beside it compares both.
 */
export function placesBeforeMore(sections: number): number | undefined {
  return sections > PLACES ? PLACES - 1 : undefined;
}
