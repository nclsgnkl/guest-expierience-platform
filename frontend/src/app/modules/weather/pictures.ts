/**
 * What the pictures are made of (`docs/design/screens-inhouse/weather.md`):
 * large ones of soft balls of cloud, small ones with firm edges.
 */
import type { Condition } from './forecast';

export type PictureSize = 'picture' | 'symbol';

/** One part, in the units of its `viewBox`. */
export type Shape =
  | {
      readonly kind: 'circle';
      readonly x: number;
      readonly y: number;
      readonly r: number;
      readonly fill: Paint;
    }
  | { readonly kind: 'path'; readonly d: string; readonly transform: string; readonly fill: Paint }
  | {
      readonly kind: 'bar';
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
      readonly look: 'fog' | 'ice';
    }
  | {
      readonly kind: 'line';
      readonly d: string;
      readonly transform: string;
      readonly look: 'ray' | 'flake';
    };

interface Stop {
  readonly at: number;
  readonly color: string;
  readonly opacity: number;
}

interface Gradient {
  /** Of the shape it fills, from 0 to 1. */
  readonly radial?: {
    readonly cx: number;
    readonly cy: number;
    readonly r: number;
    readonly fx: number;
    readonly fy: number;
  };
  readonly linear?: {
    readonly x1: number;
    readonly y1: number;
    readonly x2: number;
    readonly y2: number;
  };
  readonly stops: readonly Stop[];
}

const stop = (at: number, role: string, opacity = 1): Stop => ({
  at,
  color: `var(--color-weather-${role})`,
  opacity,
});

const DOWN = { x1: 0, y1: 0, x2: 0, y2: 1 };
const CENTRE = { cx: 0.5, cy: 0.5, r: 0.5, fx: 0.5, fy: 0.5 };
/** Light from the top left. */
const LIT = { ...CENTRE, fx: 0.42, fy: 0.32 };

/** A ball of cloud, one of the darker lowest row, and the shadow behind either. */
const ball = (cloud: 'cloud' | 'storm') => ({
  top: {
    radial: LIT,
    stops: [
      stop(0, `${cloud}-1`),
      stop(0.45, `${cloud}-1`, 0.96),
      stop(0.75, `${cloud}-2`, 0.6),
      stop(1, `${cloud}-2`, 0),
    ],
  },
  low: {
    radial: LIT,
    stops: [
      stop(0, `${cloud}-2`),
      stop(0.5, `${cloud}-2`, 0.9),
      stop(0.8, `${cloud}-2`, 0.45),
      stop(1, `${cloud}-2`, 0),
    ],
  },
  shade: {
    radial: CENTRE,
    stops: [
      stop(0, `${cloud}-3`),
      stop(0.55, `${cloud}-3`, 0.75),
      stop(0.8, `${cloud}-3`, 0.3),
      stop(1, `${cloud}-3`, 0),
    ],
  },
});
const CLOUD_BALL = ball('cloud');
const STORM_BALL = ball('storm');

const GRADIENTS = {
  sun: {
    radial: { cx: 0.34, cy: 0.26, r: 0.85, fx: 0.34, fy: 0.26 },
    stops: [stop(0, 'sun-1'), stop(0.5, 'sun-2'), stop(1, 'sun-3')],
  },
  'sun-glow': {
    radial: CENTRE,
    stops: [stop(0, 'sun-2', 0.5), stop(0.45, 'sun-2', 0.22), stop(1, 'sun-2', 0)],
  },
  moon: {
    linear: { x1: 0.1, y1: 0, x2: 0.8, y2: 1 },
    stops: [stop(0, 'moon-1'), stop(0.5, 'moon-2'), stop(1, 'moon-3')],
  },
  'moon-glow': {
    radial: CENTRE,
    stops: [stop(0, 'moon-2', 0.4), stop(0.5, 'moon-2', 0.14), stop(1, 'moon-2', 0)],
  },
  'cloud-top': CLOUD_BALL.top,
  'cloud-low': CLOUD_BALL.low,
  'cloud-shade': CLOUD_BALL.shade,
  'storm-top': STORM_BALL.top,
  'storm-low': STORM_BALL.low,
  'storm-shade': STORM_BALL.shade,
  cloud: { linear: DOWN, stops: [stop(0, 'cloud-1'), stop(0.45, 'cloud-2'), stop(1, 'edge')] },
  storm: { linear: DOWN, stops: [stop(0, 'storm-1'), stop(1, 'storm-3')] },
  drop: { linear: DOWN, stops: [stop(0, 'drop-1'), stop(1, 'drop-2')] },
  bolt: { linear: DOWN, stops: [stop(0, 'sun-1'), stop(0.4, 'sun-2'), stop(1, 'sun-3')] },
} satisfies Record<string, Gradient>;

export type GradientName = keyof typeof GRADIENTS;

/** A gradient, or a role as a plain colour. */
export type Paint =
  | { readonly gradient: GradientName; readonly color?: undefined }
  | { readonly color: string; readonly gradient?: undefined };

/** Those a picture needs, for its `<defs>`. */
export function gradientsOf(
  shapes: readonly Shape[],
): readonly (Gradient & { name: GradientName })[] {
  const names = shapes.flatMap((shape) =>
    'fill' in shape && shape.fill.gradient ? [shape.fill.gradient] : [],
  );
  return [...new Set(names)].map((name) => ({ name, ...GRADIENTS[name] }));
}

/* Drawn around 0, 0, but for the cloud. */
const CRESCENT = 'M6 -29A30 30 0 1 0 29 8A24 24 0 0 1 6 -29Z';
const CRESCENT_RADIUS = 30;
const STAR = 'M0 -6Q1 -1 6 0Q1 1 0 6Q-1 1 -6 0Q-1 -1 0 -6Z';
const DROP = 'M0 -8C3.2 -3.2 4.6 -.6 4.6 2.2A4.6 4.6 0 0 1 -4.6 2.2C-4.6 -.6 -3.2 -3.2 0 -8Z';
const FLAKE_ARM = 'M0 -6V6M-2.2 -4.6L0 -2.6L2.2 -4.6M-2.2 4.6L0 2.6L2.2 4.6';
const BOLT = 'M4 -17L-10 4H-1L-5 19L11 -4H2L8 -17Z';
const CLOUD = 'M13 36a7.5 7.5 0 0 1-1-14.9A11.5 11.5 0 0 1 33.9 18.4A8.9 8.9 0 0 1 35 36Z';

type Place = readonly [x: number, y: number, scale: number];

const at = ([x, y, scale]: Place, turn = 0) =>
  `translate(${x} ${y}) scale(${scale})${turn ? ` rotate(${turn})` : ''}`;

const filled = (d: string, place: Place, gradient: GradientName, turn = 0): Shape => ({
  kind: 'path',
  d,
  transform: at(place, turn),
  fill: { gradient },
});

const circle = (x: number, y: number, r: number, gradient: GradientName): Shape => ({
  kind: 'circle',
  x,
  y,
  r,
  fill: { gradient },
});

const drops = (...places: Place[]): Shape[] =>
  places.map((place) => filled(DROP, place, 'drop', 14));

const flakes = (...places: Place[]): Shape[] =>
  places.flatMap((place) =>
    [0, 60, 120].map((turn): Shape => ({
      kind: 'line',
      d: FLAKE_ARM,
      transform: at(place, turn),
      look: 'flake',
    })),
  );

const stars = (role: 'moon-2' | 'moon-3', ...places: Place[]): Shape[] =>
  places.map((place) => ({
    kind: 'path',
    d: STAR,
    transform: at(place),
    fill: { color: `var(--color-weather-${role})` },
  }));

const bar = (look: 'fog' | 'ice', x: number, y: number, width: number, height: number): Shape => ({
  kind: 'bar',
  x,
  y,
  width,
  height,
  look,
});

const crescent = (x: number, y: number, radius: number) =>
  filled(CRESCENT, [x, y, radius / CRESCENT_RADIUS], 'moon');

/* The balls of the large clouds, those of the lowest row marked. */
type Ball = readonly [x: number, y: number, radius: number, low?: 'low'];
// prettier-ignore
const BANK: readonly Ball[] = [
  [22, 85, 15], [41, 72, 20], [141, 80, 16], [123, 67, 22], [104, 82, 18], [59, 82, 19], [80, 89, 19],
  [31, 92, 13, 'low'], [51, 95, 19, 'low'], [77, 100, 16, 'low'], [100, 96, 20, 'low'], [124, 92, 16, 'low'],
  [140, 89, 11, 'low'],
];
// prettier-ignore
const MASS: readonly Ball[] = [
  [27, 76, 20], [132, 74, 21], [46, 56, 24], [113, 54, 26], [80, 41, 31], [62, 66, 25], [98, 66, 27], [80, 76, 24],
  [128, 84, 16, 'low'], [32, 86, 16, 'low'], [55, 89, 21, 'low'], [83, 94, 17, 'low'], [107, 88, 21, 'low'],
];
const BEHIND: readonly Ball[] = [
  [142, 58, 17],
  [86, 38, 19],
  [126, 44, 21],
  [106, 34, 23],
];

/** Under each ball lies a slightly larger one in the shadow's tone; both fade out, which takes no filter. */
const balls = (
  list: readonly Ball[],
  [dx, dy, scale]: Place = [0, 0, 1],
  cloud: 'cloud' | 'storm' = 'cloud',
): Shape[] =>
  list.flatMap(([x, y, radius, low]) => {
    const ballAt = (down: number, grown: number, gradient: GradientName) =>
      circle(dx + scale * x, dy + scale * (y + radius * down), scale * radius * grown, gradient);
    return [
      ballAt(0.07, 1.04, `${cloud}-shade`),
      ballAt(-0.04, 1, low ? `${cloud}-low` : `${cloud}-top`),
    ];
  });

type Drawing = (night: boolean) => readonly Shape[];

const softLight = (night: boolean, x: number, y: number, r: number): Shape[] =>
  night
    ? [circle(x, y, r * 2, 'moon-glow'), crescent(x, y, r)]
    : [circle(x, y, r * 2.1, 'sun-glow'), circle(x, y, r, 'sun')];

const HIGH: Place = [8, 0, 0.9];

/** 160 × 128 */
const PICTURES: Readonly<Record<Condition, Drawing>> = {
  clear: (night) =>
    night
      ? [
          ...softLight(true, 80, 60, 36),
          ...stars('moon-2', [118, 34, 1.3], [132, 62, 0.8], [124, 86, 0.6]),
        ]
      : softLight(false, 80, 62, 38),
  'partly-cloudy': (night) => [
    ...softLight(night, 82, 50, 35),
    ...(night ? stars('moon-2', [128, 26, 1.1], [140, 46, 0.7]) : []),
    ...balls(BANK),
  ],
  cloudy: (night) => [...softLight(night, 112, 36, 27), ...balls(MASS, [-6, 14, 0.96])],
  overcast: () => [...balls(BEHIND, [6, 2, 0.95], 'storm'), ...balls(MASS, [-6, 18, 0.92])],
  fog: () => [
    ...balls(MASS, HIGH),
    bar('fog', 22, 90, 104, 6),
    bar('fog', 38, 101, 100, 6),
    bar('fog', 28, 112, 84, 6),
  ],
  drizzle: () => [...balls(MASS, HIGH), ...drops([52, 98, 0.8], [82, 104, 0.8], [110, 98, 0.8])],
  rain: () => [
    ...balls(MASS, HIGH),
    ...drops([46, 98, 1.15], [70, 108, 1.15], [92, 98, 1.15], [116, 108, 1.15]),
  ],
  showers: (night) => [
    ...softLight(night, 112, 30, 24),
    ...balls(MASS, [6, 8, 0.82]),
    ...drops([46, 100, 1.1], [72, 110, 1.1], [98, 100, 1.1]),
  ],
  'heavy-rain': () => [
    ...balls(MASS, HIGH, 'storm'),
    ...drops([36, 96, 1.3], [56, 110, 1.3], [76, 97, 1.3], [96, 111, 1.3], [118, 97, 1.3]),
  ],
  sleet: () => [
    ...balls(MASS, HIGH),
    ...drops([50, 100, 1.15], [104, 100, 1.15]),
    ...flakes([77, 107, 1.2], [128, 106, 1]),
  ],
  snow: () => [
    ...balls(MASS, HIGH),
    ...flakes([46, 98, 1.15], [74, 109, 1.3], [102, 98, 1.15], [124, 110, 0.95]),
  ],
  'freezing-rain': () => [
    ...balls(MASS, [14, -8, 0.82], 'storm'),
    ...drops([56, 80, 1], [82, 80, 1], [108, 80, 1]),
    bar('ice', 42, 91, 80, 6.5),
  ],
  thunderstorm: () => [
    ...balls(MASS, HIGH, 'storm'),
    filled(BOLT, [80, 98, 1.25], 'bolt'),
    ...drops([46, 98, 1.1], [114, 98, 1.1]),
  ],
};

const firmLight = (night: boolean, x: number, y: number, r: number): Shape[] =>
  night
    ? [crescent(x, y, r * 1.3)]
    : [
        ...[0, 45, 90, 135, 180, 225, 270, 315].map((turn): Shape => ({
          kind: 'line',
          d: `M0 ${-(r + 3.6)}V${-(r * 1.38 + 3.6)}`,
          transform: at([x, y, 1], turn),
          look: 'ray',
        })),
        circle(x, y, r, 'sun'),
      ];

const firmCloud = (x: number, y: number, scale: number, cloud: 'cloud' | 'storm' = 'cloud') =>
  filled(CLOUD, [x, y, scale], cloud);

/** 48 × 48 */
const SYMBOLS: Readonly<Record<Condition, Drawing>> = {
  clear: (night) =>
    night
      ? [crescent(22, 25, 15), ...stars('moon-3', [37, 12, 0.8], [41, 23, 0.5])]
      : firmLight(false, 24, 24, 10.5),
  'partly-cloudy': (night) => [...firmLight(night, 20, 19, 9), firmCloud(12.5, 13.5, 0.78)],
  cloudy: (night) => [...firmLight(night, 32, 15, 7), firmCloud(-2, 6, 0.95)],
  overcast: () => [firmCloud(13, -1, 0.74, 'storm'), firmCloud(-1, 8, 0.92)],
  fog: () => [firmCloud(1, -6, 0.95), bar('fog', 8, 32, 32, 3.4), bar('fog', 13, 38.5, 26, 3.4)],
  drizzle: () => [firmCloud(1, -5, 0.95), ...drops([16, 37, 0.5], [24.5, 41, 0.5], [33, 37, 0.5])],
  rain: () => [firmCloud(1, -5, 0.95), ...drops([14, 38, 0.72], [24, 41, 0.72], [34, 38, 0.72])],
  showers: (night) => [
    ...firmLight(night, 33, 13, 6.5),
    firmCloud(-1, 1, 0.84),
    ...drops([13, 39, 0.7], [22, 41.5, 0.7], [31, 39, 0.7]),
  ],
  'heavy-rain': () => [
    firmCloud(1, -5, 0.95, 'storm'),
    ...drops(
      [10.5, 37, 0.72],
      [17.5, 42, 0.72],
      [24.5, 37, 0.72],
      [31.5, 42, 0.72],
      [38, 37, 0.72],
    ),
  ],
  sleet: () => [
    firmCloud(1, -5, 0.95),
    ...drops([14, 38.5, 0.74], [35, 38.5, 0.74]),
    ...flakes([24.5, 39.5, 0.82]),
  ],
  snow: () => [firmCloud(1, -5, 0.95), ...flakes([13, 38, 0.76], [24.5, 41, 0.76], [36, 38, 0.76])],
  'freezing-rain': () => [
    firmCloud(1, -6, 0.95, 'storm'),
    ...drops([15, 35.5, 0.66], [24.5, 35.5, 0.66], [34, 35.5, 0.66]),
    bar('ice', 7, 41.5, 35, 3.6),
  ],
  thunderstorm: () => [
    firmCloud(1, -5, 0.95, 'storm'),
    filled(BOLT, [24.5, 35, 0.66], 'bolt'),
    ...drops([12.5, 38, 0.68], [36, 38, 0.68]),
  ],
};

/** The parts from back to front. By night a moon stands for the sun, where there is one. */
export function shapesOf(
  condition: Condition,
  night: boolean,
  size: PictureSize,
): readonly Shape[] {
  return (size === 'picture' ? PICTURES : SYMBOLS)[condition](night);
}

/** Whether the symbol shows a sun, and by night the moon. */
export const hasLight = (condition: Condition) => SYMBOLS[condition].length > 0;
