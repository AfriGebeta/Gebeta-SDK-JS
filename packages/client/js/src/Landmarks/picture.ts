import { boundsOf } from './ModelRenderer';
import type { Instance, Lighting, ModelRenderer } from './ModelRenderer';
import { lookAt, multiply, perspective } from './matrix';
import type { Vec3 } from './matrix';

const FIELD_OF_VIEW = 30;
/** Towers fit into the round picture; wide, flat models fill it. */
const FIT = { tall: 1, flat: 0.62 };
/** Height of the camera over the model, and how far it stands to the side of the front, in degrees */
const ELEVATION = 28;
const SIDE = 20;

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/** Picture of one model, alone, seen from the side it faces. */
export function drawPicture(
  renderer: ModelRenderer,
  model: Instance,
  lighting: Lighting,
  facing: number,
  pixels: number
): HTMLCanvasElement {
  const { min, max } = boundsOf(model);
  const [x, y, z] = max.map((v, i) => v - min[i]);
  const center = max.map((v, i) => (v + min[i]) / 2) as Vec3;
  const radius = Math.hypot(x, y, z) / 2;
  const fit = y > Math.max(x, z) ? FIT.tall : FIT.flat;
  const distance = (radius * fit) / Math.sin(toRadians(FIELD_OF_VIEW / 2));
  const bearing = toRadians(facing + SIDE);
  const eye: Vec3 = [
    center[0] + distance * Math.sin(bearing) * Math.cos(toRadians(ELEVATION)),
    center[1] + distance * Math.sin(toRadians(ELEVATION)),
    center[2] - distance * Math.cos(bearing) * Math.cos(toRadians(ELEVATION)),
  ];
  const matrix = multiply(
    perspective(toRadians(FIELD_OF_VIEW), distance / 100, distance + radius * 2),
    lookAt(eye, center)
  );
  const data = renderer.drawPicture([model], { matrix, eye, lighting }, pixels);

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = pixels;
  const context = canvas.getContext('2d');
  context?.putImageData(new ImageData(toScreen(data, pixels), pixels, pixels), 0, 0);
  return canvas;
}

/** Render targets are upside down, with linear colors multiplied by their alpha. */
export function toScreen(data: Uint8Array, pixels: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(data.length);
  const row = pixels * 4;
  for (let y = 0; y < pixels; y++) {
    for (let x = 0; x < row; x += 4) {
      const from = (pixels - 1 - y) * row + x;
      const to = y * row + x;
      const alpha = data[from + 3];
      for (let i = 0; i < 3 && alpha > 0; i++) {
        const linear = Math.min(1, data[from + i] / alpha);
        out[to + i] =
          255 * (linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055);
      }
      out[to + 3] = alpha;
    }
  }
  return out;
}
