/** Crown + trunk of one tree, unit sized: crown radius 1, total height about 2.4. */
export interface TreeMesh {
  /** x, y, z, then 1 for crown or 0 for trunk */
  vertices: Float32Array;
  indices: Uint16Array;
}

const T = (1 + Math.sqrt(5)) / 2;
const ICOSAHEDRON = [
  [-1, T, 0], [1, T, 0], [-1, -T, 0], [1, -T, 0], [0, -1, T], [0, 1, T],
  [0, -1, -T], [0, 1, -T], [T, 0, -1], [T, 0, 1], [-T, 0, -1], [-T, 0, 1],
]; // prettier-ignore
const FACES = [
  [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4],
  [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8],
  [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
]; // prettier-ignore

/** Height of the crown's centre, in crown radii. */
export const CROWN_CENTER = 1.45;
/** Half the crown's height, in crown radii. */
export const CROWN_HALF_HEIGHT = 1.02;

/**
 * A soft round tree. `detail` 1 is an 80-triangle crown with a trunk for trees near the camera,
 * 0 a 20-triangle crown for the ones far away.
 */
export function createTreeMesh(detail: 0 | 1, clumpy = false): TreeMesh {
  let points = ICOSAHEDRON.map(normalize);
  let faces = FACES;
  if (detail === 1) {
    const middle = new Map<string, number>();
    points = points.slice();
    const mid = (a: number, b: number): number => {
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      let index = middle.get(key);
      if (index === undefined) {
        index = points.push(normalize(points[a].map((v, i) => v + points[b][i]))) - 1;
        middle.set(key, index);
      }
      return index;
    };
    faces = faces.flatMap(([a, b, c]) => {
      const [ab, bc, ca] = [mid(a, b), mid(b, c), mid(c, a)];
      return [
        [a, ab, ca],
        [b, bc, ab],
        [c, ca, bc],
        [ab, bc, ca],
      ];
    });
  }

  const vertices: number[] = [];
  const indices: number[] = [];
  const crown = (
    ball: number[][],
    triangles: number[][],
    size: number,
    [cx, cy, cz]: [number, number, number]
  ) => {
    const base = vertices.length / 4;
    for (const [x, y, z] of ball) {
      // Slightly uneven, fuller at the bottom: reads as foliage, not as a ball.
      const bump =
        size * (1 + (clumpy ? 0.14 : 0.07) * Math.sin(x * 5.1 + z * 3.7) * Math.cos(y * 4.3));
      const taper = 1 - 0.12 * z;
      vertices.push(
        cx + x * bump * taper,
        cy + y * bump * taper,
        CROWN_CENTER + cz + z * CROWN_HALF_HEIGHT * bump,
        1
      );
    }
    indices.push(...triangles.flat().map(i => base + i));
  };
  if (clumpy && detail === 1) {
    const small = ICOSAHEDRON.map(normalize);
    crown(points, faces, 0.86, [0, 0, 0]);
    crown(small, FACES, 0.56, [0.36, -0.16, 0.6]);
    crown(small, FACES, 0.54, [-0.46, 0.34, -0.22]);
  } else crown(points, faces, 1, [0, 0, 0]);

  if (detail === 1) {
    const base = vertices.length / 4;
    const sides = 4;
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      vertices.push(Math.cos(a) * 0.13, Math.sin(a) * 0.13, 0, 0);
      vertices.push(Math.cos(a) * 0.09, Math.sin(a) * 0.09, 0.8, 0);
      const j = (i + 1) % sides;
      indices.push(base + 2 * i, base + 2 * j, base + 2 * j + 1);
      indices.push(base + 2 * i, base + 2 * j + 1, base + 2 * i + 1);
    }
  }
  return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) };
}

function normalize(v: number[]): number[] {
  const length = Math.hypot(v[0], v[1], v[2]);
  return v.map(c => c / length);
}
