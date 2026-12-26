/**
 * Whether the guest app's white symbols would be hard to see on this colour: below 3 : 1. The
 * same goes for its symbols in this colour on the bright menu and the widgets. It writes no text
 * in these colours or on them.
 */
export function tooPale(colour: string): boolean {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const part = parseInt(colour.slice(start, start + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 1.05 / (0.2126 * red + 0.7152 * green + 0.0722 * blue + 0.05) < 3;
}
