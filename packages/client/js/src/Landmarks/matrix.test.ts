import {
  IDENTITY,
  compose,
  determinant,
  isOffScreen,
  lookAt,
  multiply,
  normalMatrix,
  perspective,
  transform,
  transformBox,
} from './matrix';
import type { Vec3 } from './matrix';

const quarterTurn = [0, Math.SQRT1_2, 0, Math.SQRT1_2]; // about +Y

describe('compose', () => {
  it('scales, then turns, then moves', () => {
    const [x, y, z] = transform(compose([10, 0, 0], quarterTurn, [2, 1, 1]), [1, 5, 0]);
    expect([x, y, z].map(v => Math.round(v * 1e6) / 1e6)).toEqual([10, 5, -2]);
  });

  it('gives a mirrored model a negative determinant', () => {
    expect(determinant(compose([0, 0, 0], quarterTurn, [-1, 1, 1]))).toBeCloseTo(-1);
  });
});

describe('normalMatrix', () => {
  it('keeps normals square to a squashed slope, on the side they were', () => {
    for (const scale of [
      [1, 0.1, 1],
      [-1, 0.1, 1],
    ]) {
      const m = compose([3, 0, 0], quarterTurn, scale);
      const n = normalMatrix(m);
      const normal = [0, 1, 2].map(r => n[r] + n[3 + r]); // of a slope facing [1, 1, 0]
      const along = [0, 1, 2].map(r => m[r] - m[4 + r]);
      const out = [0, 1, 2].map(r => m[r] + m[4 + r]);
      const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i], 0);
      expect(dot(normal, along)).toBeCloseTo(0);
      expect(dot(normal, out)).toBeGreaterThan(0);
    }
  });
});

describe('boxes', () => {
  const box = { min: [-1, 0, -2] as Vec3, max: [1, 4, 2] as Vec3 };

  it('stay upright around what turns inside them', () => {
    const { min, max } = transformBox(compose([0, 1, 0], quarterTurn, [1, 1, 1]), box);
    [-2, 1, -1].forEach((v, i) => expect(min[i]).toBeCloseTo(v));
    [2, 5, 1].forEach((v, i) => expect(max[i]).toBeCloseTo(v));
  });

  it('are off screen only when nothing of them can be seen', () => {
    const view = (eye: Vec3, target: Vec3) =>
      multiply(perspective(0.6, 0.1, 100), lookAt(eye, target));
    expect(isOffScreen(view([0, 2, 20], [0, 2, 0]), box)).toBe(false);
    expect(isOffScreen(view([0, 2, 0], [0, 2, -9]), box)).toBe(false); // from inside
    expect(isOffScreen(view([0, 2, 20], [30, 2, 0]), box)).toBe(true);
    expect(isOffScreen(view([0, 2, 20], [0, 2, 40]), box)).toBe(true); // behind the camera
    expect(isOffScreen(IDENTITY, { min: [2, 0, 0], max: [3, 1, 1] })).toBe(true);
  });
});
