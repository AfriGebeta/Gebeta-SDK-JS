/** The little matrix math landmark models need. Matrices are column-major, as WebGL takes them. */

export type Vec3 = [number, number, number];
export type Mat4 = number[];

export interface Box {
  min: Vec3;
  max: Vec3;
}

export const IDENTITY: Mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** `a × b`, in 64-bit: map matrices lose centimeters in 32. */
export function multiply(a: ArrayLike<number>, b: ArrayLike<number>): Mat4 {
  const out: Mat4 = [];
  for (let c = 0; c < 16; c += 4) {
    for (let r = 0; r < 4; r++) {
      out.push(a[r] * b[c] + a[4 + r] * b[c + 1] + a[8 + r] * b[c + 2] + a[12 + r] * b[c + 3]);
    }
  }
  return out;
}

/** Scale, then rotate by the quaternion `[x, y, z, w]`, then move. */
export function compose(
  [tx, ty, tz]: ArrayLike<number> & Iterable<number>,
  [x, y, z, w]: ArrayLike<number> & Iterable<number>,
  [sx, sy, sz]: ArrayLike<number> & Iterable<number>
): Mat4 {
  return [
    (1 - 2 * (y * y + z * z)) * sx,
    2 * (x * y + z * w) * sx,
    2 * (x * z - y * w) * sx,
    0,
    2 * (x * y - z * w) * sy,
    (1 - 2 * (x * x + z * z)) * sy,
    2 * (y * z + x * w) * sy,
    0,
    2 * (x * z + y * w) * sz,
    2 * (y * z - x * w) * sz,
    (1 - 2 * (x * x + y * y)) * sz,
    0,
    tx,
    ty,
    tz,
    1,
  ];
}

/** Turns normals with a model, also one that is squashed: the inverse transpose, up to its length. */
export function normalMatrix(m: Mat4): number[] {
  const [a, b, c, , d, e, f, , g, h, i] = m;
  const sign = Math.sign(determinant(m)) || 1;
  return [
    e * i - f * h,
    f * g - d * i,
    d * h - e * g,
    c * h - b * i,
    a * i - c * g,
    b * g - a * h,
    b * f - c * e,
    c * d - a * f,
    a * e - b * d,
  ].map(v => v * sign);
}

/** Of the 3×3 part: negative when the matrix mirrors, and turns front faces into back faces. */
export function determinant([a, b, c, , d, e, f, , g, h, i]: Mat4): number {
  return a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
}

/** `m × [x, y, z, 1]` */
export function transform(m: ArrayLike<number>, [x, y, z]: Vec3): [number, number, number, number] {
  const row = (r: number) => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r];
  return [row(0), row(1), row(2), row(3)];
}

const corners = ({ min, max }: Box): Vec3[] =>
  [0, 1, 2, 3, 4, 5, 6, 7].map(i => [
    (i & 1 ? max : min)[0],
    (i & 2 ? max : min)[1],
    (i & 4 ? max : min)[2],
  ]);

export function boxAround(points: Iterable<ArrayLike<number>>): Box {
  const box: Box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const point of points) {
    for (let i = 0; i < 3; i++) {
      box.min[i] = Math.min(box.min[i], point[i]);
      box.max[i] = Math.max(box.max[i], point[i]);
    }
  }
  return box;
}

/** The upright box around a turned one */
export function transformBox(m: Mat4, box: Box): Box {
  return boxAround(corners(box).map(corner => transform(m, corner)));
}

export const joinBoxes = (boxes: Box[]): Box => boxAround(boxes.flatMap(b => [b.min, b.max]));

/** Is all of the box beyond one edge of the screen? */
export function isOffScreen(matrix: Mat4, box: Box): boolean {
  const clip = corners(box).map(corner => transform(matrix, corner));
  return [0, 1, 2].some(
    i => clip.every(point => point[i] > point[3]) || clip.every(point => point[i] < -point[3])
  );
}

export function perspective(fieldOfView: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fieldOfView / 2);
  const depth = near - far;
  return [
    f,
    0,
    0,
    0,
    0,
    f,
    0,
    0,
    0,
    0,
    (far + near) / depth,
    -1,
    0,
    0,
    (2 * far * near) / depth,
    0,
  ];
}

const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const normalize = (a: Vec3): Vec3 => {
  const length = Math.hypot(...a);
  return [a[0] / length, a[1] / length, a[2] / length];
};

/** The view of a camera at `eye`, upright, looking at `target` */
export function lookAt(eye: Vec3, target: Vec3): Mat4 {
  const z = normalize([eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]]);
  const x = normalize(cross([0, 1, 0], z));
  const y = cross(z, x);
  return [
    x[0],
    y[0],
    z[0],
    0,
    x[1],
    y[1],
    z[1],
    0,
    x[2],
    y[2],
    z[2],
    0,
    -dot(x, eye),
    -dot(y, eye),
    -dot(z, eye),
    1,
  ];
}
