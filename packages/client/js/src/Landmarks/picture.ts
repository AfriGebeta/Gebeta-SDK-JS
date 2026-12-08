import { Box3, PerspectiveCamera, Sphere, Vector3, WebGLRenderTarget } from 'three';
import type { Object3D, Scene, WebGLRenderer } from 'three';

const FIELD_OF_VIEW = 30;
/** Towers fit into the round picture; wide, flat models fill it. */
const FIT = { tall: 1, flat: 0.62 };
/** Height of the camera over the model, and how far it stands to the side of the front, in degrees */
const ELEVATION = 28;
const SIDE = 20;

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/** Picture of one model, alone in its scene, seen from the side it faces. */
export function drawPicture(
  renderer: WebGLRenderer,
  scene: Scene,
  model: Object3D,
  facing: number,
  pixels: number
): HTMLCanvasElement {
  const box = new Box3().setFromObject(model);
  const { center, radius } = box.getBoundingSphere(new Sphere());
  const { x, y, z } = box.getSize(new Vector3());
  const fit = y > Math.max(x, z) ? FIT.tall : FIT.flat;
  const distance = (radius * fit) / Math.sin(toRadians(FIELD_OF_VIEW / 2));
  const bearing = toRadians(facing + SIDE);
  const camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, distance / 100, distance + radius * 2);
  camera.position
    .set(
      Math.sin(bearing) * Math.cos(toRadians(ELEVATION)),
      Math.sin(toRadians(ELEVATION)),
      -Math.cos(bearing) * Math.cos(toRadians(ELEVATION))
    )
    .multiplyScalar(distance)
    .add(center);
  camera.lookAt(center);

  const others = scene.children.filter(
    child => child !== model && child.visible && !('isLight' in child)
  );
  const target = new WebGLRenderTarget(pixels, pixels, { samples: 4 });
  const data = new Uint8Array(pixels * pixels * 4);
  others.forEach(other => (other.visible = false));
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.readRenderTargetPixels(target, 0, 0, pixels, pixels, data);
  renderer.setRenderTarget(null);
  target.dispose();
  others.forEach(other => (other.visible = true));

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
