/** Less than this is rounding, not something hidden. */
const TOLERANCE_PX = 2;

/** Where the widgets lie in the column, in px. */
export interface Arrangement {
  /** The height of what can be seen at once. */
  readonly view: number;
  readonly heights: readonly number[];
  /** From the top of the first widget. */
  readonly tops: readonly number[];
  /** Not all fit: a strip below them says how many follow. */
  readonly strip: boolean;
  /**
   * Empty space after the last widget: just as much as the first one from which
   * the rest fits needs to get to the top.
   */
  readonly rest: number;
}

export function arrange(
  wanted: readonly number[],
  available: number,
  gap: number,
  strip: number,
): Arrangement {
  const stacked = (view: number) => {
    const heights = wanted.map((height) => Math.min(height, view));
    const tops = heights.map((_, i) =>
      heights.slice(0, i).reduce((top, height) => top + height + gap, 0),
    );
    return { view, heights, tops, total: tops.length ? tops.at(-1)! + heights.at(-1)! : 0 };
  };

  const { total: needed, ...all } = stacked(available);
  if (needed <= available + TOLERANCE_PX) {
    return { ...all, strip: false, rest: 0 };
  }
  const { view, heights, tops, total } = stacked(Math.max(0, available - strip));
  const last = tops.find((top) => total - top <= view + TOLERANCE_PX) ?? 0;
  return { view, heights, tops, strip: true, rest: Math.max(0, view - (total - last)) };
}

export interface Visibility {
  /** How much of its height lies below the edge, when it is cut there; else 0. */
  readonly cut: number;
  /** Not all of it can be seen. */
  readonly partial: boolean;
}

/** What can be seen of each widget, and how many end below the edge. */
export function visibility({ view, heights, tops }: Arrangement, scrolled: number) {
  const below = heights.map((height, i) => tops[i]! + height - scrolled - view);
  const widgets = below.map<Visibility>((hidden, i) => ({
    cut: hidden > TOLERANCE_PX && hidden < heights[i]! ? hidden : 0,
    partial: hidden > TOLERANCE_PX || tops[i]! < scrolled - TOLERANCE_PX,
  }));
  return { widgets, following: below.filter((hidden) => hidden > TOLERANCE_PX).length };
}

/** How a widget lies while its settings are open, in px. */
export interface Unfolded {
  /** How much higher it is than otherwise. */
  readonly grow: number;
  /** How far its top edge, and all above it, have moved up. */
  readonly up: number;
  /** `needed` is more than the column has: the fields scroll. */
  readonly long: boolean;
}

/**
 * Room for the settings of widget `i`, which need `needed`: free space below comes
 * first, then it grows by half to each side, always fully visible. Once open
 * (`before`), its top edge stays where it is as long as there is room below.
 */
export function unfold(
  { view, heights, tops }: Arrangement,
  scrolled: number,
  i: number,
  needed: number,
  before: Unfolded | null,
): Unfolded {
  const height = Math.min(Math.max(heights[i]!, needed), view);
  const grow = Math.round(height - heights[i]!);
  const at = tops[i]! - scrolled;
  const end = tops.at(-1)! + heights.at(-1)! - scrolled + grow;
  const wanted = before?.up ?? Math.min(grow / 2, Math.max(0, end - view));
  const up = Math.round(Math.min(Math.max(wanted, at + height - view), at));
  return { grow, up, long: needed > height + 1 };
}
