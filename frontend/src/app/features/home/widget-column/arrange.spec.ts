import { describe, expect, it } from 'vitest';

import { arrange, visibility } from './arrange';

/** A column of 700 px, 12 px between the widgets, a strip of 28 px. */
const column = (...heights: number[]) => arrange(heights, 700, 12, 28);
const following = (arrangement: ReturnType<typeof column>, scrolled: number) =>
  visibility(arrangement, scrolled).following;

describe('arrange', () => {
  it('leaves widgets that all fit alone, also when they fill the column exactly', () => {
    expect(column(200, 300)).toEqual({
      view: 700,
      heights: [200, 300],
      tops: [0, 212],
      strip: false,
      rest: 0,
    });
    expect(column(344, 344).strip).toBe(false);
    expect(column()).toMatchObject({ strip: false, rest: 0, tops: [] });
  });

  it('cuts one that is higher than the column to its height, without a strip when it is alone', () => {
    expect(column(9000)).toMatchObject({ heights: [700], strip: false });
    expect(column(9000, 100)).toMatchObject({ heights: [672, 100], strip: true });
  });

  it.each([
    ['of the same height', [350, 350, 350], 2],
    ['with a low one at the end', [350, 150, 130, 112], 1],
    ['with a high one at the end', [150, 130, 650], 2],
    ['with one as high as the column at the end', [150, 130, 9000], 2],
    ['with one as high as the column in between', [350, 9000, 112, 112], 2],
  ])('lets the first widget to the top from which the rest fits, %s', (_, heights, first) => {
    const { view, tops, heights: shown, rest } = column(...heights);
    const end = tops.at(-1)! + shown.at(-1)! + rest;

    expect(end - view).toBeCloseTo(tops[first]!); // as far as it scrolls
    expect(rest).toBeGreaterThanOrEqual(0);
    expect(tops.at(-1)! + shown.at(-1)! - tops[first]!).toBeLessThanOrEqual(view);
  });

  it('counts what is not fully visible yet, down to none at the end', () => {
    const six = column(348, 152, 128, 9000, 112, 112);

    expect(following(six, 0)).toBe(3);
    expect(following(six, six.tops[1]!)).toBe(3);
    expect(following(six, six.tops[3]!)).toBe(2);
    expect(following(six, six.tops[4]!)).toBe(0);
  });

  it('tells which one the edge cuts, and which are not there in full', () => {
    const { widgets } = visibility(column(300, 300, 300, 300), 312);

    expect(widgets).toEqual([
      { cut: 0, partial: true }, // scrolled past
      { cut: 0, partial: false },
      { cut: 0, partial: false },
      { cut: 252, partial: true }, // of its 300
    ]);
  });
});
