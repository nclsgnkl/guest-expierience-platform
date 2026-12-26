/** Drawn finer than any screen shows them. */
const FINENESS = 3;
/** Of an image, in rem: a pin or cluster with its shadow. */
const SIZE = 5;

export interface PinColors {
  readonly fill: string;
  readonly ink: string;
  readonly benefit: string;
  readonly benefitInk: string;
  readonly shadow: string;
}

/** For MapLibre's `addImage`. */
export interface MapImage {
  readonly data: ImageData;
  readonly pixelRatio: number;
}

/**
 * Pins as images, for the many that are drawn into the map. The glyphs are paths on a
 * field of 256, as Phosphor's are.
 *
 * @param rem pixels
 */
export function pinPainter(colors: PinColors, rem: number) {
  const unit = rem * FINENESS;
  const middle = SIZE / 2;

  function paint(draw: (pen: CanvasRenderingContext2D) => void): MapImage {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = Math.round(SIZE * unit);
    const pen = canvas.getContext('2d')!;
    pen.scale(unit, unit);
    draw(pen);
    return { data: pen.getImageData(0, 0, canvas.width, canvas.height), pixelRatio: FINENESS };
  }

  function disc(pen: CanvasRenderingContext2D, radius: number, shadow: number): void {
    pen.save();
    pen.shadowColor = colors.shadow;
    pen.shadowBlur = shadow * unit;
    pen.shadowOffsetY = 0.15 * unit;
    pen.beginPath();
    pen.arc(middle, middle, radius, 0, 2 * Math.PI);
    pen.fillStyle = colors.ink;
    pen.fill();
    pen.restore();
    pen.beginPath();
    pen.arc(middle, middle, radius - 0.15, 0, 2 * Math.PI);
    pen.fillStyle = colors.fill;
    pen.fill();
  }

  function glyph(
    pen: CanvasRenderingContext2D,
    svg: string,
    ink: string,
    x: number,
    y: number,
    size: number,
  ): void {
    pen.save();
    pen.translate(x - size / 2, y - size / 2);
    pen.scale(size / 256, size / 256);
    pen.fillStyle = ink;
    for (const [, path] of svg.matchAll(/ d="([^"]+)"/g)) {
      pen.fill(new Path2D(path));
    }
    pen.restore();
  }

  return {
    pin: (category: string, benefit: string | null) =>
      paint((pen) => {
        disc(pen, 1.375, 0.4);
        glyph(pen, category, colors.ink, middle, middle, 1.5);
        if (benefit !== null) {
          const [x, y] = [middle - 1.2, middle - 1.1];
          pen.beginPath();
          pen.roundRect(x - 0.7, y - 0.7, 1.4, 1.4, 0.4);
          pen.fillStyle = colors.benefit;
          pen.fill();
          pen.lineWidth = 0.1;
          pen.strokeStyle = colors.benefitInk;
          pen.stroke();
          glyph(pen, benefit, colors.benefitInk, x, y, 1);
        }
      }),
    cluster: () =>
      paint((pen) => {
        disc(pen, 2.1, 0.6);
        pen.beginPath();
        pen.arc(middle, middle, 1.65, 0, 2 * Math.PI);
        pen.lineWidth = 0.15;
        pen.strokeStyle = colors.ink;
        pen.stroke();
      }),
  };
}
