export type Rgb = [number, number, number];

/** sRGB to linear light, 0 to 1 */
const toLinear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

/** `0xrrggbb` in linear light, which is what shaders calculate with */
export function linearRgb(hex: number): Rgb {
  return [
    toLinear((hex >> 16) / 255),
    toLinear(((hex >> 8) & 255) / 255),
    toLinear((hex & 255) / 255),
  ];
}

/**
 * How bright a CSS color is, 0 to 1, or `null` when it isn't one. The browser reads it, so every
 * notation works.
 */
export function brightness(css: string): number | null {
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return null;
  // An invalid color leaves the one before.
  const read = (before: string) => {
    context.fillStyle = before;
    context.fillStyle = css;
    return String(context.fillStyle);
  };
  const color = read('#000000');
  if (color !== read('#ffffff')) return null;
  const [r, g, b] = color.startsWith('#')
    ? linearRgb(parseInt(color.slice(1), 16))
    : (color.match(/[\d.]+/g) ?? []).map(v => toLinear(Number(v) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
