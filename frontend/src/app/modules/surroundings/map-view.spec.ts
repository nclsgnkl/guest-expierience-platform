import { describe, expect, it } from 'vitest';

import {
  arrange,
  arrangeRoute,
  closestZoom,
  fanBeside,
  fanOut,
  hidden,
  nearest,
  wrapped,
  type Spot,
  type Stand,
  fitting,
  fromMap,
  onMap,
} from './map-view';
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
    expect(distances(900, 1000, 1100, 1800)).toEqual([900, 1000]);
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

  it('leaves a pin as it stands as long as that hides nothing, then turns it the short way', () => {
    const kept = { turn: 180, arm: 2.45, name: null };
    expect(arrange([spot(20, 0, { kept })], home)[0]).toEqual(kept);

    const below = { x: 20, y: 2.45, cluster: true };
    const [turned] = arrange([spot(20, 0, { kept })], home, [below]);
    expect(turned!.turn).not.toBe(180);
    expect(Math.abs(turned!.turn - 180)).toBeLessThanOrEqual(180);
    // unless it has to wait
    expect(arrange([spot(20, 0, { kept, held: true })], home, [below])[0]).toEqual(kept);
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

describe('arrange, with groups the property would hide', () => {
  const property = { x: 0, y: 0, name: 'Eure Unterkunft' };
  type At = { x: number; y: number };
  const headAt = ({ x, y }: At, { turn, arm }: Stand): At => {
    const angle = (turn * Math.PI) / 180;
    return { x: x + arm * Math.sin(angle), y: y - arm * Math.cos(angle) };
  };
  const pin = (x: number, y: number, rest: Partial<Spot> = {}): Spot => ({
    x,
    y,
    name: null,
    ...rest,
  });
  /** Whether a disc hides nothing of the property, nor lies below it. */
  const besideProperty = ({ x, y }: At, name: string) => {
    const half = (name.length * 0.56 + 1.1) / 2;
    const symbol = Math.max(Math.abs(x), Math.abs(y)) >= 2 + 2.1 - 1e-6;
    return symbol && (Math.abs(x) >= half + 2.1 - 1e-6 || y + 2.1 <= 2.2 || y - 2.1 >= 4.2);
  };

  it('finds those whose number is in danger', () => {
    const near = (x: number, y: number) => hidden({ x, y }, property);
    expect([near(0, 0), near(3, 0), near(4, 5), near(0, 5)]).toEqual([true, true, true, true]);
    expect([near(4, 0), near(0, -4), near(0, 6), near(8, 3)]).toEqual([false, false, false, false]);
  });

  it.each(['Eure Unterkunft', 'Your accommodation'])(
    'puts them as near as there is room, beside the property and "%s", all pins and each other',
    (name) => {
      for (let x = -4; x <= 4; x++) {
        for (let y = -3; y <= 5; y++) {
          const groups = [
            { x, y },
            { x: -x, y: 1 },
          ];
          const pins = [pin(0.5, 0), pin(-1, 1), pin(12, 0), pin(-9, -3)];
          const stands = arrange(pins, { ...property, name }, [], groups);
          expect(stands).toHaveLength(6);
          const heads = stands.map((stand, i) => headAt([...pins, ...groups][i]!, stand));
          for (const [i, head] of heads.entries()) {
            if (i < pins.length) {
              continue;
            }
            expect(besideProperty(head, name), `${x} ${y}`).toBe(true);
            expect(stands[i]!.arm).toBeLessThan(10);
            for (const other of heads.slice(0, i)) {
              expect(Math.hypot(head.x - other.x, head.y - other.y)).toBeGreaterThan(3.7);
            }
          }
        }
      }
    },
  );

  it('leaves the numbers of the others to be read, also in an old town full of them', () => {
    const others = [-8, -4, 0, 4, 8].flatMap((x) =>
      [-9, -5, 7, 11].map((y) => ({ x, y, cluster: true })),
    );
    const [stand] = arrange([], property, others, [{ x: 0.5, y: 1 }]);
    const head = headAt({ x: 0.5, y: 1 }, stand!);
    expect(besideProperty(head, property.name)).toBe(true);
    for (const { x, y } of others) {
      expect(Math.max(Math.abs(head.x - x), Math.abs(head.y - y))).toBeGreaterThan(2.1 + 0.7);
    }
  });

  it('leaves them where they are when a pin gets its name, and that pin too', () => {
    const group = { x: 1, y: 0 };
    const pins = [pin(7, -1), pin(-3, -6)];
    const before = arrange(pins, property, [], [group]);
    const kept = { ...group, kept: before[2]! };
    for (const tapped of [0, 1]) {
      const order = [tapped, 1 - tapped];
      const spots = order.map((i) => ({
        ...pins[i]!,
        kept: before[i]!,
        ...(i === tapped && { name: 'Wirtshaus Fuchsgrund', first: true }),
      }));
      const after = arrange(spots, property, [], [kept]);
      expect(after[2]).toEqual(before[2]);
      expect(after[0]).toMatchObject({ turn: before[tapped]!.turn, arm: before[tapped]!.arm });
      expect(after[0]!.name).not.toBeNull();
    }
    // but it gives way to one that stands there
    const inTheWay = headAt(group, before[2]!);
    const standing = pin(inTheWay.x, inTheWay.y + 2.45, {
      kept: { turn: 0, arm: 2.45, name: null },
    });
    expect(arrange([standing], property, [], [kept])[1]).not.toEqual(before[2]);
    // unless it has to wait
    expect(arrange([standing], property, [], [{ ...kept, held: true }])[1]).toEqual(before[2]);
  });

  it('spreads one out where all its places have room beside the property', () => {
    for (const count of [2, 5, 9]) {
      const spots = fanOut(count);
      const { x: across, y: down } = fanBeside({ x: 0, y: 3 }, property, count);
      for (const { x, y } of spots) {
        const [left, top] = [Math.abs(across + x), 3 + down + y];
        expect(left > 2 + 1.375 || Math.abs(top) > 2 + 1.375, `${count}`).toBe(true);
        expect(left > 4.75 + 1.375 || top + 1.375 < 2.2 || top - 1.375 > 4.2).toBe(true);
      }
    }
  });
});

it('puts a long name into two lines about as long', () => {
  expect(wrapped('Graß')).toEqual({ lines: ['Graß'], whole: true });
  expect(wrapped('Neutraubling Haidauer Straße').lines).toEqual([
    'Neutraubling',
    'Haidauer Straße',
  ]);
  expect(wrapped('Bad Abbach Kaiser-Therme').lines).toEqual(['Bad Abbach', 'Kaiser-Therme']);
  // both are cut with "…"
  expect(wrapped('Regensburg Margaretenau / Krankenhaus Barmherzige Brüder').whole).toBe(false);
  expect(wrapped('Mobilitätsdrehscheibe')).toEqual({
    lines: ['Mobilitätsdrehscheibe'],
    whole: false,
  });
});

describe('arrangeRoute', () => {
  const home = { x: 0, y: 0, name: 'Eure Unterkunft' };
  const end = (x: number, y: number) => ({
    x,
    y,
    name: ['Langer Name', 'der Endstation'],
    first: true,
    size: 0.64,
  });

  it('names both ends beside the property, whose names stay clear of each other', () => {
    const { stands } = arrangeRoute([end(1, 1), end(-1, 1)], home, []);
    const [one, other] = stands.map(({ name }, i) => ({ x: name!.x + (i ? -1 : 1), y: name!.y }));
    // 14 letters and two lines
    expect(Math.abs(one!.x - other!.x) > 8.9 || Math.abs(one!.y - other!.y) > 2.7).toBe(true);
  });

  it('leaves the name of the stop out where one of an end is', () => {
    const here = { x: 20, y: 0, name: 'Halt' };
    expect(arrangeRoute([here], home, []).stands[0]!.name).not.toBeNull();
    const { stands } = arrangeRoute([end(20, 0.2), here], home, []);
    expect(stands.map(({ name }) => name !== null)).toEqual([true, false]);
  });

  it('names the stops beside their dots as long as there is room', () => {
    const dot = (x: number, y: number, name: string | null = 'Dom') => ({ x, y, name });
    const { sides } = arrangeRoute([], home, [dot(20, 0), dot(20, 1), dot(0, 0), dot(30, 0, null)]);
    expect(sides[0]).toBe('right');
    expect(sides[1]).not.toBe('above');
    expect(sides.slice(2)).toEqual([null, null]);

    // nor over the dot of another stop
    expect(arrangeRoute([], home, [dot(20, 0), dot(21, 0, null)]).sides[0]).toBe('left');
    // nor beyond the edge of the map
    const seen = { left: 10, right: 20.5, top: -5, bottom: 5 };
    expect(arrangeRoute([], home, [dot(20, 0)], seen).sides[0]).toBe('left');
    expect(arrangeRoute([], home, [dot(20, 0, 'x'.repeat(60))]).sides[0]).toBeNull();
  });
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

describe('fitting', () => {
  const pins = (zoom: number) => ({ left: -2, right: 2 + 2 ** zoom, top: -3, bottom: 1 });

  it('comes as close as the way with its pins and names has room', () => {
    const room = { width: 20, height: 30 };
    const { zoom, whole } = fitting(pins, room, 16);
    expect(whole).toEqual(pins(zoom));
    expect(whole.right - whole.left).toBeLessThanOrEqual(room.width);
    expect(whole.right - whole.left).toBeGreaterThan(0.75 * room.width);
    expect(fitting(pins, room, 2).zoom).toBe(2);
  });

  it('gives up where the pins alone are larger than the map', () => {
    expect(fitting(pins, { width: 1, height: 1 }, 16).zoom).toBeLessThan(16);
  });

  it('finds the place back from the map', () => {
    const at = { lat: 49.02, lon: 12.1 };
    const back = fromMap(onMap(at, 12, 12.8), 12, 12.8);
    expect(back.lat).toBeCloseTo(at.lat, 8);
    expect(back.lon).toBeCloseTo(at.lon, 8);
  });
});
