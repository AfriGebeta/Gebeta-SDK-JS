/** A point in local metres: x east, y south (see `LocalFrame`). */
export type Point = [number, number];
/** `[minX, minY, maxX, maxY]` */
export type Box = [number, number, number, number];

export const distance = (a: Point, b: Point): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Unit vector from `a` to `b`. */
export function direction(a: Point, b: Point): Point {
  const length = distance(a, b) || 1;
  return [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
}

/** `p` moved `along` metres in direction `d` and `right` metres to the right of it. */
export function offset(p: Point, d: Point, along: number, right = 0): Point {
  return [p[0] + d[0] * along - d[1] * right, p[1] + d[1] * along + d[0] * right];
}

export function lineLength(line: Point[]): number {
  let total = 0;
  for (let i = 1; i < line.length; i++) total += distance(line[i - 1], line[i]);
  return total;
}

/** The point `s` metres along `line` (clamped to its end). */
export function pointAlong(line: Point[], s: number): Point {
  for (let i = 1; i < line.length; i++) {
    const length = distance(line[i - 1], line[i]);
    if (s <= length && length > 0) return lerp(line[i - 1], line[i], s / length);
    s -= length;
  }
  return line[line.length - 1];
}

export function distanceToLine(p: Point, line: Point[]): number {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length2 = dx * dx + dy * dy;
    const t = length2 > 0 ? clamp01(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2) : 0;
    best = Math.min(best, Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]));
  }
  return best;
}

/** Evenly spaced points at most `step` metres apart, ends included. */
export function resample(line: Point[], step: number): Point[] {
  const cumulative = [0];
  for (let i = 1; i < line.length; i++) {
    cumulative.push(cumulative[i - 1] + distance(line[i - 1], line[i]));
  }
  const total = cumulative[cumulative.length - 1];
  const count = Math.max(2, Math.ceil(total / step) + 1);
  const out: Point[] = [];
  let segment = 0;
  for (let i = 0; i < count; i++) {
    const s = (total * i) / (count - 1);
    while (segment < line.length - 2 && cumulative[segment + 1] < s) segment++;
    const length = cumulative[segment + 1] - cumulative[segment];
    const t = length > 0 ? clamp01((s - cumulative[segment]) / length) : 0;
    out.push(lerp(line[segment], line[segment + 1], t));
  }
  return out;
}

/** Moving average over `radius` neighbours; the ends stay where they are. */
export function smooth(points: Point[], radius: number): Point[] {
  if (radius < 1) return points;
  return points.map((p, i) => {
    const w = Math.min(radius, i, points.length - 1 - i);
    if (w === 0) return p;
    let [x, y] = [0, 0];
    for (let j = i - w; j <= i + w; j++) {
      x += points[j][0];
      y += points[j][1];
    }
    return [x / (2 * w + 1), y / (2 * w + 1)];
  });
}

/** The parts of `line` inside `box`. */
export function clipLine(line: Point[], box: Box): Point[][] {
  const parts: Point[][] = [];
  let current: Point[] | null = null;
  for (let i = 1; i < line.length; i++) {
    const range = clipSegment(line[i - 1], line[i], box);
    if (!range) {
      current = null;
      continue;
    }
    const [t0, t1] = range;
    if (!current || t0 > 0) parts.push((current = [lerp(line[i - 1], line[i], t0)]));
    current.push(lerp(line[i - 1], line[i], t1));
    if (t1 < 1) current = null;
  }
  return parts;
}

/** Liang-Barsky: the part of segment ab inside the box, as fractions of its length. */
function clipSegment(a: Point, b: Point, box: Box): [number, number] | null {
  let [t0, t1] = [0, 1];
  for (const axis of [0, 1] as const) {
    const d = b[axis] - a[axis];
    const low = box[axis] - a[axis];
    const high = box[axis + 2] - a[axis];
    if (d === 0) {
      if (low > 0 || high < 0) return null;
      continue;
    }
    t0 = Math.max(t0, Math.min(low / d, high / d));
    t1 = Math.min(t1, Math.max(low / d, high / d));
  }
  return t0 < t1 ? [t0, t1] : null;
}

export function boundsOf(line: Point[]): Box {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of line) {
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
  }
  return box;
}

export const overlaps = (a: Box, b: Box): boolean =>
  a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

/** Where segments ab and cd cross, or `null`. */
export function intersection(a: Point, b: Point, c: Point, d: Point): Point | null {
  const det = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
  if (!det) return null;
  const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / det;
  const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / det;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? lerp(a, b, t) : null;
}

function lerp(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
