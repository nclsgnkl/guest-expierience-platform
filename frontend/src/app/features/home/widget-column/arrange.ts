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
