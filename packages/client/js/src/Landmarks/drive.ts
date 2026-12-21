/**
 * Models that drive along a path, such as buses on their route. Where a model is depends only on the
 * clock and the path, so every map shows it in the same place and nothing is kept between frames.
 *
 * The position is `start + speed × seconds since 1970`, wrapped round the route: millions of laps by
 * now, so the route's length has to come out exactly the same everywhere. It is measured on the
 * earth (haversine, between the `[lng, lat]` points as given), never in a map's local frame, which
 * depends on where that map happens to put its origin.
 */

export type LngLat = [number, number];
export type Distance = (a: LngLat, b: LngLat) => number;

/** Mean earth radius in meters, as everywhere that has to agree on a route's length */
export const EARTH_RADIUS = 6371008.8;

/** Meters between two `[lng, lat]` points along the earth */
export function haversine(a: LngLat, b: LngLat): number {
  const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad;
  const dLng = (b[0] - a[0]) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface Drive {
  points: LngLat[];
  /** Meters along the path at each point */
  along: number[];
  length: number;
  speed: number;
  start: number;
  /** Half the distance between the front and rear axles */
  half: number;
}

/** Where a model stands, and the rotation about +Y that turns its front (-Z) along the path. */
export interface Pose {
  x: number;
  z: number;
  rotation: number;
}

export function makeDrive(
  path: LngLat[],
  speed: number,
  start: number,
  wheelbase: number,
  distance: Distance = haversine
): Drive | null {
  const points: LngLat[] = [];
  const along: number[] = [];
  let length = 0;
  for (const point of path) {
    if (points.length > 0) {
      const step = distance(points[points.length - 1], point);
      if (step < 1e-6) continue;
      length += step;
    }
    points.push(point);
    along.push(length);
  }
  if (points.length < 2 || !(speed > 0)) return null;
  return { points, along, length, speed, start, half: Math.min(wheelbase, length) / 2 };
}

/** The point `s` meters along, clamped to the ends. */
export function pointAt(drive: Drive, s: number): LngLat {
  const { points, along, length } = drive;
  const at = Math.max(0, Math.min(length, s));
  let lo = 0;
  let hi = along.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (along[mid] <= at) lo = mid;
    else hi = mid;
  }
  const t = (at - along[lo]) / (along[hi] - along[lo] || 1);
  const [a, b] = [points[lo], points[hi]];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** Meters along the path of the model's middle, `seconds` after 00:00 UTC, 1 January 1970. */
export function distanceAt(drive: Drive, seconds: number): number {
  const { length, speed, start, half } = drive;
  const span = length - 2 * half;
  if (span <= 0) return half;
  return half + ((((start + speed * seconds) % span) + span) % span);
}

/**
 * Where the model is `seconds` after 1970, in the map's local frame (`toLocal`: `[lng, lat]` to
 * meters `[east, south]`). It stands between its axles, each on the path, so it turns through bends
 * the way a vehicle does instead of snapping at corners; at the end it starts over at the beginning.
 */
export function poseAt(
  drive: Drive,
  seconds: number,
  toLocal: (point: LngLat) => [number, number] = point => point
): Pose {
  const s = distanceAt(drive, seconds);
  const [fx, fz] = toLocal(pointAt(drive, s + drive.half));
  const [rx, rz] = toLocal(pointAt(drive, s - drive.half));
  // bearing clockwise from north (-z); the model's front faces -Z, so it turns by minus the bearing
  const bearing = Math.atan2(fx - rx, -(fz - rz));
  return { x: (fx + rx) / 2, z: (fz + rz) / 2, rotation: -bearing };
}
