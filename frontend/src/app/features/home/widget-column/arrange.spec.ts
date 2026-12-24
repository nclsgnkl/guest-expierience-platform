import { describe, expect, it } from 'vitest';

import { arrange, unfold, visibility } from './arrange';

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

describe('unfold', () => {
  const three = column(200, 200, 200); // 624 of 700 px
  const open = (i: number, needed: number, arrangement = three, scrolled = 0) =>
    unfold(arrangement, scrolled, i, needed, null);

  it('changes nothing when the settings need no more than the widget has', () => {
    expect(open(1, 150)).toEqual({ grow: 0, up: 0, long: false });
  });

  it('takes the free space below first, then half of it from each side', () => {
    expect(open(1, 260)).toEqual({ grow: 60, up: 0, long: false });
    expect(open(1, 300)).toEqual({ grow: 100, up: 24, long: false });
    expect(open(1, 400)).toEqual({ grow: 200, up: 100, long: false });
  });

  it('keeps it fully visible: the first one grows down, the last one up', () => {
    expect(open(0, 500)).toEqual({ grow: 300, up: 0, long: false });
    expect(open(2, 500)).toEqual({ grow: 300, up: 224, long: false });
  });

  it('fills the column at most, wherever it was', () => {
    const { tops } = three;
    [0, 1, 2].forEach((i) => expect(open(i, 9000)).toEqual({ grow: 500, up: tops[i], long: true }));
  });

  it('brings one that is cut off at the top or the bottom fully into view', () => {
    const many = column(300, 300, 300, 300); // 672 px without the strip
    expect(open(2, 100, many)).toEqual({ grow: 0, up: 252, long: false });
    expect(open(0, 100, many, 50)).toEqual({ grow: 0, up: -50, long: false });
  });

  it('keeps the top edge when other choices need more or less, as long as there is room', () => {
    const before = open(1, 400); // from 112 to 512 px
    expect(unfold(three, 0, 1, 588, before)).toMatchObject({ grow: 388, up: 100 });
    expect(unfold(three, 0, 1, 650, before)).toMatchObject({ grow: 450, up: 162 });
    expect(unfold(three, 0, 1, 250, before)).toMatchObject({ grow: 50, up: 100 });
  });
});
