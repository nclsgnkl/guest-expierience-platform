import { describe, expect, it } from 'vitest';

import { arrange, closestZoom, fanOut, nearest, type Spot } from './map-view';
import type { GuestPlace } from './places';

describe('closestZoom', () => {
  it('stops where the box has no finer tiles', () => {
    expect(closestZoom(0)).toBeGreaterThan(17);
    expect(closestZoom(20)).toBe(closestZoom(0));
    // tiles to z13, then to z8: two levels closer is still readable
    expect(closestZoom(25)).toBe(15);
    expect(closestZoom(40)).toBe(15);
    expect(closestZoom(50)).toBe(10);
    expect(closestZoom(400)).toBe(10);
  });

  it('falls without a jump', () => {
    for (let km = 0; km < 60; km += 0.1) {
      const step = closestZoom(km) - closestZoom(km + 0.1);
      expect(step).toBeGreaterThanOrEqual(0);
      expect(step).toBeLessThan(0.2);
    }
  });
});

describe('nearest', () => {
  const place = (distance: number, recommended = false) =>
    ({ id: `${distance}`, distance, recommended }) as GuestPlace;

  it('takes the nearest within 25 km, recommended or not', () => {
    const places = [place(400_000, true), place(40_000, true), place(300, true), place(20)];
    expect(nearest(places).map(({ id }) => id)).toEqual(['20', '300']);
    expect(nearest([place(26_000), place(40_000, true)])).toEqual([]);
  });

  it('leaves far ones out as soon as there is a near one', () => {
    const distances = (...metres: number[]) =>
      nearest(metres.map((metre) => place(metre))).map(({ distance }) => distance);
    expect(distances(50, 110, 180, 360, 500, 9600, 24_000)).toEqual([50, 110, 180, 360, 500]);
    expect(distances(50, 800, 1000, 1100)).toEqual([50, 800, 1000]);
    // none near: the nearest one and those that hardly take the map farther out
    expect(distances(4000, 7000, 24_000)).toEqual([4000, 7000]);
    expect(distances(18_000, 24_000, 36_000)).toEqual([18_000, 24_000]);
  });

  it('leaves the farther ones out when there are many', () => {
    const near = nearest(Array.from({ length: 300 }, (_, i) => place(300 - i)));
    expect(near.length).toBeLessThan(50);
    expect(near[0]!.distance).toBe(1);
  });
});

describe('arrange', () => {
  const home = { x: 0, y: 0, name: 'Eure Unterkunft' };
  const spot = (x: number, y: number, rest: Partial<Spot> = {}): Spot => ({
    x,
    y,
    name: null,
    ...rest,
  });
  const heads = (spots: Spot[]) =>
    arrange(spots, home).map(({ turn, arm }, i) => {
      const { x, y } = spots[i]!;
      const angle = (turn * Math.PI) / 180;
      return [x + arm * Math.sin(angle), y - arm * Math.cos(angle)] as const;
    });

  it('leaves pins upright that have room', () => {
    expect(arrange([spot(20, 0), spot(-20, 5)], home).map(({ turn }) => turn)).toEqual([0, 0]);
  });

  it('hides neither the property nor another pin at the same spot', () => {
    const atHome = [spot(0, 0), spot(0, 0.5), spot(1, 0), spot(0, 4.5)];
    const all = heads([...atHome, spot(20, 0), spot(20, 0), spot(20, 0)]);
    for (const [i, [x, y]] of all.entries()) {
      expect(Math.max(Math.abs(x), Math.abs(y))).toBeGreaterThan(3.5);
      for (const [otherX, otherY] of all.slice(i + 1)) {
        expect(Math.hypot(x - otherX, y - otherY)).toBeGreaterThan(3);
      }
    }
  });

  it('finds room for eight recommendations next to the property', () => {
    const all = heads(Array.from({ length: 8 }, (_, i) => spot(i / 10, i / 20)));
    for (const [i, [x, y]] of all.entries()) {
      for (const [otherX, otherY] of all.slice(i + 1)) {
        expect(Math.hypot(x - otherX, y - otherY)).toBeGreaterThan(3);
      }
    }
  });

  it('turns away from what the map draws, and leaves out a name over it', () => {
    const cluster = (x: number, y: number) => ({ x, y, cluster: true });
    const named = { name: 'Dom' };

    // above the first spot, below the second one
    const stands = arrange([spot(20, 0, named), spot(40, 0, named)], home, [
      cluster(20, -2.5),
      cluster(40, 2),
    ]);
    expect(stands[0]!.turn).not.toBe(0);
    expect(stands[1]).toMatchObject({ turn: 0, name: null });

    // nor does an arm run through a number: the one straight up would
    expect(arrange([spot(20, 0)], home, [cluster(20, -1.5)])[0]!.turn).not.toBe(0);

    // on all sides: then as without it
    const around = [-6, -3, 0, 3, 6].flatMap((x) =>
      [-6, -3, 0, 3, 6].map((y) => cluster(20 + x, y)),
    );
    expect(arrange([spot(20, 0)], home, around)[0]!.turn).toBe(0);
  });

  it('shows a name only where it covers nothing', () => {
    const named = { name: 'Wirtshaus Fuchsgrund' };
    const stands = arrange([spot(20, 0, named), spot(24, 0.5, named), spot(40, 0, named)], home);
    expect(stands.map(({ name }) => name && name.y > 0)).toEqual([true, null, true]);
  });

  it('shows the name of the chosen one also where the map draws something', () => {
    const spots = [spot(20, 0, { name: 'Hofladen', first: true }), spot(20, 0), spot(20, 0)];
    const everywhere = [-4, 0, 4].flatMap((x) =>
      [-8, -4, 0, 4, 8].map((y) => ({ x: 20 + x, y, cluster: false })),
    );
    expect(arrange(spots, home, everywhere)[0]!.name).not.toBeNull();
  });

  it.each(['Eure Unterkunft', 'Your accommodation'])(
    'keeps the names of the chosen ones off the property and "%s", however near they are',
    (name) => {
      const size = (text: string) => Math.min(18, text.length * 0.56 + 1.1);
      type Box = { x: number; y: number; width: number; height: number };
      const apart = (one: Box, other: Box) =>
        Math.abs(one.x - other.x) >= (one.width + other.width) / 2 - 1e-6 ||
        Math.abs(one.y - other.y) >= (one.height + other.height) / 2 - 1e-6;
      const property = [
        { x: 0, y: 0, width: 4, height: 4 },
        { x: 0, y: 3, width: size(name), height: 1.6 },
      ];
      const names = ['Trattoria Sonnenhof', 'Mobilitätsdrehscheibe Unterer Wöhrd'];
      for (let x = -6; x <= 6; x++) {
        for (let y = -6; y <= 6; y++) {
          const spots = names.map((name, i) => spot(x + i / 2, y, { name, first: true }));
          const boxes = arrange(spots, { ...home, name }).flatMap((stand, i) => {
            const at = spots[i]!;
            const angle = (stand.turn * Math.PI) / 180;
            const label = { width: size(names[i]!), height: 1.6 };
            expect(stand.name).not.toBeNull();
            return [
              {
                x: at.x + stand.arm * Math.sin(angle),
                y: at.y - stand.arm * Math.cos(angle),
                width: 3.4,
                height: 3.4,
              },
              { x: at.x + stand.name!.x, y: at.y + stand.name!.y + 0.8, ...label },
            ];
          });
          const all = [...property, ...boxes];
          for (const [i, one] of all.entries()) {
            for (const other of all.slice(Math.max(i + 1, property.length))) {
              expect(apart(one, other), `${x} ${y} ${i}`).toBe(true);
            }
          }
        }
      }
    },
  );
});

it('spreads out a cluster so that each place can be tapped', () => {
  for (const count of [2, 3, 5, 8, 9, 30]) {
    const spots = fanOut(count);
    expect(spots).toHaveLength(count);
    for (const [i, { x, y }] of spots.entries()) {
      for (const other of spots.slice(i + 1)) {
        expect(Math.hypot(x - other.x, y - other.y)).toBeGreaterThan(2.75);
      }
    }
  }
});
