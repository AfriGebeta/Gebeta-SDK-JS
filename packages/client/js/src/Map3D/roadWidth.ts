/** Road widths in pixels by zoom, as the 3D style draws them (`road-<class>` line-width). */
const WIDTHS: Record<string, Array<[number, number]>> = {
  motorway: [[15, 12.81], [16, 18.38], [17, 23.1], [18, 35.7], [19, 57.75]],
  trunk: [[15, 12.2], [16, 17.5], [17, 22], [18, 34], [19, 55]],
  primary: [[15, 11], [16, 16], [17, 20], [18, 31], [19, 50]],
  secondary: [[15, 7.5], [16, 11], [17, 14.5], [18, 25], [19, 42]],
  tertiary: [[15, 6.5], [16, 10], [17, 13], [18, 22], [19, 38]],
  minor: [[15, 3.8], [16, 6], [17, 10], [18, 17], [19, 30]],
  service: [[15, 2.6], [16, 4], [17, 7], [18, 12], [19, 22]],
}; // prettier-ignore
/** MapLibre's `exponential 1.4` interpolation of the road width. */
export function roadWidth(roadClass: string, zoom: number): number {
  const stops = WIDTHS[roadClass];
  if (zoom <= stops[0][0]) return stops[0][1];
  let i = 1;
  while (i < stops.length - 1 && zoom > stops[i][0]) i++;
  const [[z0, w0], [z1, w1]] = [stops[i - 1], stops[i]];
  const t = (1.4 ** (Math.min(zoom, z1) - z0) - 1) / (1.4 ** (z1 - z0) - 1);
  return w0 + (w1 - w0) * t;
}

export function metersPerPixel(zoom: number, lat: number): number {
  return (78271.517 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
}
